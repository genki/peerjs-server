REG := asia-east1-docker.pkg.dev/shot/docker
TAG := $(REG)/peerjs
B := --platform linux/amd64
image: image.out builder.out
image.out: Dockerfile $(shell find src -type f)
	docker build $(B) -t $(TAG) --target production --iidfile image.out .

builder: builder.out
builder.out:
	docker build $(B) --target build --iidfile builder.out .

auth:
	gcloud auth print-access-token | \
	docker login -u oauth2accesstoken --password-stdin https://asia.gcr.io
push: image.out auth
	docker push $(TAG)

build:
	pnpm run build
test: build
	pnpm run test

run: build
	node dist/bin/peerjs.js --port 9000 --path peerjs \
		--privKey certs/test.key \
		--sslcert ./certs/oreore.ca --sslkey ./certs/tuitui.local.key \
