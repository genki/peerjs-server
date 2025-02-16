FROM docker.io/library/node:18.19.1 AS build
RUN mkdir /peer-server
WORKDIR /peer-server
COPY package.json package-lock.json ./
RUN rm -f /root/.npmrc
RUN npm config set registry https://registry.npmjs.org/
RUN echo "registry=https://registry.npmjs.org/" > /root/.npmrc
RUN npm clean-install
RUN npm i @parcel/watcher @parcel/optimizer-swc
COPY . ./
RUN npm run build
RUN npm run test

FROM docker.io/library/node:18.19.1-alpine AS production
RUN mkdir /peer-server
WORKDIR /peer-server
COPY package.json package-lock.json ./
RUN npm clean-install --omit=dev
COPY --from=build /peer-server/dist/bin/peerjs.js ./
COPY ./certs ./certs
ENV PORT=9000
EXPOSE ${PORT}
ENTRYPOINT ["node", "peerjs.js"]
