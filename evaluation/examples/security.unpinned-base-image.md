# `security.unpinned-base-image`

## Dockerfile

As found, in `Dockerfile`:

```dockerfile
FROM node:latest
WORKDIR /app
COPY . .
USER node
CMD ["node", "server.js"]
```

As advised:

```dockerfile
FROM node:22.12-slim
WORKDIR /app
COPY . .
USER node
CMD ["node", "server.js"]
```
