import { EventEmitter } from "node:events";
import type { IncomingMessage } from "node:http";
import type WebSocket from "ws";
import { Errors, MessageType } from "../../enums.ts";
import type { IClient } from "../../models/client.ts";
import { Client } from "../../models/client.ts";
import type { IConfig } from "../../config/index.ts";
import type { IRealm } from "../../models/realm.ts";
import { WebSocketServer as Server } from "ws";
import type { Server as HttpServer } from "node:http";
import type { Server as HttpsServer } from "node:https";
import { IMessage } from "../../models/message.js";
import fs from "node:fs";
import crypto from "node:crypto";
const subtle = crypto.webcrypto.subtle;
type CryptoKey = Awaited<ReturnType<typeof subtle.importKey>>;

export interface IWebSocketServer extends EventEmitter {
	readonly path: string;
}

type CustomConfig = Pick<
	IConfig,
	"path" | "key" | "privKey" | "concurrent_limit" | "createWebSocketServer"
>;

const WS_PATH = "peerjs";
const TIME_SLOT = 60*1000;
const SIGTS_COUNT = 3;


const genKey = async (key:Uint8Array):Promise<CryptoKey> => {
  return await subtle.importKey('raw', key,
    {name: 'AES-GCM', length: 256}, true, ['encrypt', 'decrypt']);
}
const encipherRaw = async (
  msg:Uint8Array, key:CryptoKey, iv:Uint8Array,
) => {
  const cipher = await subtle.encrypt({name: 'AES-GCM', iv}, key, msg);
  return new Uint8Array(cipher);
};

export class WebSocketServer extends EventEmitter implements IWebSocketServer {
	public readonly path: string;
	private readonly realm: IRealm;
	private readonly config: CustomConfig;
	public readonly socketServer: Server;
  private readonly privkey?: Promise<CryptoKey>;
  private TS = 0;
  private sigTSs:string[] = [];

	constructor({
		server,
		realm,
		config,
	}: {
		server: HttpServer | HttpsServer;
		realm: IRealm;
		config: CustomConfig;
	}) {
		super();

		this.setMaxListeners(0);

		this.realm = realm;
		this.config = config;

		const path = this.config.path;
		this.path = `${path}${path.endsWith("/") ? "" : "/"}${WS_PATH}`;

		const options: WebSocket.ServerOptions = {
			path: this.path,
			server,
		};

		this.socketServer = config.createWebSocketServer
			? config.createWebSocketServer(options)
			: new Server(options);

		this.socketServer.on("connection", (socket, req) => {
			this._onSocketConnection(socket, req);
		});
		this.socketServer.on("error", (error: Error) => {
			this._onSocketError(error);
		});

    const keyPath = this.config.privKey;
    if (keyPath) {
      const key = fs.readFileSync(keyPath, 'utf8');
      // base64 encoded private key for signing
      const skey = Uint8Array.from(atob(key), c => c.charCodeAt(0));
      this.privkey = genKey(skey);
      this.genSigTS();
    }
  }

  private genSigTS() {
    const now = Date.now();
    const TS = Math.floor(now/TIME_SLOT);
    if (TS !== this.TS) {
      this.TS = TS;
      const iv = new Uint8Array(12);
      for (let i = 0; i < 12; i++) iv[i] = (TS*i) & 0xFF;
      this.privkey?.then(async (sk) => {
        const msg = new TextEncoder().encode(TS.toString());
        const c = await encipherRaw(msg, sk, iv);
        const sig = btoa(String.fromCharCode(...c)).
          replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
        this.sigTSs.push(sig);
        // remove old signatures
        while (this.sigTSs.length > SIGTS_COUNT) this.sigTSs.shift();
      }).catch(console.error);
    }
    setTimeout(() => { this.genSigTS() }, (TS + 1)*TIME_SLOT - now);
  }

  private closeOldestClient() {
		const clientId = this.realm.getOldestClientId();
    if (!clientId) return;

    const client = this.realm.getClientById(clientId);
		if (!client) return;

    console.log(`Closing oldest client: ${clientId}`);
		try {
			client.getSocket()?.close();
		} finally {
			this.realm.clearMessageQueue(clientId);
			this.realm.removeClientById(clientId);
			client.setSocket(null);
		}
  }

	private _onSocketConnection(socket: WebSocket, req: IncomingMessage): void {
		// An unhandled socket error might crash the server. Handle it first.
		socket.on("error", (error) => {
			this._onSocketError(error);
		});

		// We are only interested in the query, the base url is therefore not relevant
		const { searchParams } = new URL(req.url ?? "", "https://peerjs");
		const { id, token, key } = Object.fromEntries(searchParams.entries());

		if (!id || !token || !key) {
			this._sendErrorAndClose(socket, Errors.INVALID_WS_PARAMETERS);
			return;
		}

    if (this.privkey) {
      if (!this.sigTSs.includes(key)) {
        this._sendErrorAndClose(socket, Errors.INVALID_KEY);
        return;
      }
    } else if (key !== this.config.key) {
			this._sendErrorAndClose(socket, Errors.INVALID_KEY);
			return;
		}

		const client = this.realm.getClientById(id);

		if (client) {
			if (token !== client.getToken()) {
				// ID-taken, invalid token
				socket.send(
					JSON.stringify({
						type: MessageType.ID_TAKEN,
						payload: { msg: "ID is taken" },
					}),
				);

				socket.close();
				return;
			}

			this._configureWS(socket, client);
			return;
		}

		this._registerClient({ socket, id, token });
	}

	private _onSocketError(error: Error): void {
		// handle error
		this.emit("error", error);
	}

	private _registerClient({
		socket,
		id,
		token,
	}: {
		socket: WebSocket;
		id: string;
		token: string;
	}): void {
		// Check concurrent limit
    while (this.realm.getClientCount() >= this.config.concurrent_limit) {
      this.closeOldestClient();
    }

		const newClient: IClient = new Client({ id, token });
		this.realm.setClient(newClient, id);
		socket.send(JSON.stringify({ type: MessageType.OPEN }));

		this._configureWS(socket, newClient);
	}

	private _configureWS(socket: WebSocket, client: IClient): void {
		client.setSocket(socket);

		// Cleanup after a socket closes.
		socket.on("close", () => {
			if (client.getSocket() === socket) {
				this.realm.removeClientById(client.getId());
				this.emit("close", client);
			}
		});

		// Handle messages from peers.
		socket.on("message", (data) => {
			try {
				// eslint-disable-next-line @typescript-eslint/no-base-to-string
				const message = JSON.parse(data.toString()) as Writable<IMessage>;

				message.src = client.getId();

				this.emit("message", client, message);
			} catch (e) {
				this.emit("error", e);
			}
		});

		this.emit("connection", client);
	}

	private _sendErrorAndClose(socket: WebSocket, msg: Errors): void {
		socket.send(
			JSON.stringify({
				type: MessageType.ERROR,
				payload: { msg },
			}),
		);

		socket.close();
	}
}

type Writable<T> = {
	-readonly [K in keyof T]: T[K];
};
