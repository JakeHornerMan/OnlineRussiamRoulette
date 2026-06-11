# Tier-1 single-node image: builds the client SPA and serves it from the
# same Colyseus server process (game + lobby + chat + voice signaling).
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json* ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm install --no-audit --no-fund
COPY shared shared
COPY server server
COPY client client
RUN npm -w client run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app /app
EXPOSE 2567
CMD ["npx", "tsx", "server/src/index.ts"]
