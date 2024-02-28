REG := asia-east1-docker.pkg.dev/shot/docker
TAG := $(REG)/peerjs
image: image.out
image.out: Dockerfile src/**/*.ts
	docker build -t $(TAG) --iidfile image.out .

build:
	pnpm run build
test: build
	pnpm run test

run: build
	node dist/bin/peerjs.js --port 9000 --privKey `cat certs/test.key`
