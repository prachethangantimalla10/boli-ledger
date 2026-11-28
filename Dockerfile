FROM node:22-alpine

WORKDIR /app

# Zero external npm dependencies required (uses native Node 22+ features & node:sqlite)
COPY package.json ./
COPY src/ ./src/
COPY data/ ./data/

ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0
ENV DATABASE_PATH=/app/data/boli-ledger.sqlite

EXPOSE 3000

# Persistent storage should be mounted to /app/data in production
VOLUME ["/app/data"]

CMD ["node", "src/server.js"]
