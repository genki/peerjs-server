import type { IMessageQueue } from "./messageQueue.ts";
import { MessageQueue } from "./messageQueue.ts";
import { randomUUID } from "node:crypto";
import type { IClient } from "./client.ts";
import type { IMessage } from "./message.ts";

export interface IRealm {
	getClientsIds(): string[];
  getClientCount(): number;

	getClientById(clientId: string): IClient | undefined;

	getClientsIdsWithQueue(): string[];

	setClient(client: IClient, id: string): void;

	removeClientById(id: string): boolean;

	getMessageQueueById(id: string): IMessageQueue | undefined;

	addMessageToQueue(id: string, message: IMessage): void;

	clearMessageQueue(id: string): void;

	generateClientId(generateClientId?: () => string): string;

  getOlderClientId(): string|undefined;
}

export class Realm implements IRealm {
	private readonly clients = new Map<string, IClient>();
	private readonly messageQueues = new Map<string, IMessageQueue>();

	public getClientsIds(): string[] {
		return [...this.clients.keys()];
	}
  public getClientCount(): number {
    return this.clients.size;
  }

	public getClientById(clientId: string): IClient | undefined {
		return this.clients.get(clientId);
	}

	public getClientsIdsWithQueue(): string[] {
		return [...this.messageQueues.keys()];
	}

	public setClient(client: IClient, id: string): void {
    this.clients.delete(id);
		this.clients.set(id, client);
	}

	public removeClientById(id: string): boolean {
		const client = this.getClientById(id);

		if (!client) return false;

		this.clients.delete(id);

		return true;
	}

	public getMessageQueueById(id: string): IMessageQueue | undefined {
		return this.messageQueues.get(id);
	}

	public addMessageToQueue(id: string, message: IMessage): void {
		if (!this.getMessageQueueById(id)) {
			this.messageQueues.set(id, new MessageQueue());
		}

		this.getMessageQueueById(id)?.addMessage(message);
	}

	public clearMessageQueue(id: string): void {
		this.messageQueues.delete(id);
	}

	public generateClientId(generateClientId?: () => string): string {
		const generateId = generateClientId ? generateClientId : randomUUID;

		let clientId = generateId();

		while (this.getClientById(clientId)) {
			clientId = generateId();
		}

		return clientId;
	}

  // 最古ピアを保存しつつ適当に古いピアのIDを返す
  public getOlderClientId(): string|undefined {
    const index = Math.floor(this.clients.size * 0.1);
    let i = 0;
    for (const [key] of this.clients.entries()) {
      if (i++ === index) return key;
    }
    return undefined;
  }
}
