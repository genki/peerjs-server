REG := asia-east1-docker.pkg.dev/shot/docker
TAG := $(REG)/peerjs
image:
	docker build -t TAG --iidfile image.ok .

build:
	pnpm run build
test: build
	pnpm run test
