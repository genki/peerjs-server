REG := us-west1-docker.pkg.dev/shot/docker
TAG := $(REG)/peerjs
B := --platform linux/amd64 --provenance false
LOCAL := DOCKER_CONTEXT=default
M1 := DOCKER_CONTEXT=m1
image: image.ok builder.out
image.ok: Dockerfile $(shell find src -type f)
	$(LOCAL) docker build $(B) -t $(TAG) --target production --iidfile image.ok .

builder: builder.out
builder.out:
	$(LOCAL) docker build $(B) --target build --iidfile builder.out .

auth:
	gcloud auth print-access-token | \
	$(LOCAL) docker login -u oauth2accesstoken \
		--password-stdin https://us-west1-docker.pkg.dev
push: image.ok auth
	$(LOCAL) docker push $(TAG)

build:
	npm run build
test: build
	npm run test

run: build
	PRIV_KEY=`cat certs/test.key` \
	node dist/bin/peerjs.js --port 9000 --path peerjs \
	  --pubkey BJOpBvXo6Ir6CJ+FbYLZLb/QI3iGkUubmI0sP17WLfMZxBkl0PfME8AFzITr88nqD5sZghBBcCIHoeBlN8QLQ8A= \
		--cors \
		--sslcert ./certs/oreore.ca --sslkey ./certs/tuitui.local.key \

run-sh:
	docker run -it --rm -p 9000:9000 --entrypoint sh $(TAG)

up:
	kubectl rollout restart deployment/peerjs-dev
	kubectl rollout restart deployment/peerjs-prod
