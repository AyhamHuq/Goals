FROM node:25-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:25-alpine
WORKDIR /app
# Production by default; compose overrides it per environment (e.g. staging).
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=builder --chown=node:node /app/dist ./dist
COPY --from=builder --chown=node:node /app/src/db/migrations ./dist/db/migrations
# Run as the unprivileged user that ships with the node image. node_modules stays root-owned
# (world-readable), which is all the app needs: it only reads from /app and writes nowhere.
USER node
EXPOSE 3001
CMD ["node", "dist/index.js"]
