# Glyphmote MCP server — container image (stdio transport).
# Build from the repository root:
#   docker build -t glyphmote-mcp .
#   docker run -i --rm glyphmote-mcp
# MCP clients can run the server over stdio with:
#   docker run -i --rm glyphmote-mcp

FROM node:22-slim AS build
WORKDIR /app
COPY mcp/package.json mcp/package-lock.json ./
RUN npm ci
COPY mcp/tsconfig.json ./
COPY mcp/src ./src
RUN npm run build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY mcp/package.json mcp/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY mcp/server.json ./
COPY mcp/README.md mcp/LICENSE ./
ENTRYPOINT ["node", "dist/index.js"]
