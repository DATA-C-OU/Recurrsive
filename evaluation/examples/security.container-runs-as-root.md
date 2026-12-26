# `security.container-runs-as-root`

## Dockerfile

As found, in `Dockerfile`:

```dockerfile
FROM node:22.12-slim
WORKDIR /app
COPY . .
RUN npm ci --omit=dev
CMD ["node", "server.js"]
```

As advised:

```dockerfile
FROM node:22.12-slim
WORKDIR /app
COPY . .
RUN npm ci --omit=dev
USER node
CMD ["node", "server.js"]
```
