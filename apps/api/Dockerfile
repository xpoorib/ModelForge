# ModelForge — API (NestJS) Dockerfile
FROM node:22-alpine AS builder

WORKDIR /app

# Cache deps at the workspace root
COPY package.json package-lock.json* ./
COPY apps/api/package.json apps/api/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN npm install --workspace=@modelforge/api --include-workspace-root=false || npm install

COPY packages/shared packages/shared
COPY apps/api apps/api
RUN npm run build --workspace=@modelforge/shared || true
RUN npm run build --workspace=@modelforge/api

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/apps/api/dist ./dist
COPY --from=builder /app/apps/api/src/database/schema.sql ./dist/database/schema.sql
COPY --from=builder /app/apps/api/src/database/migrate.ts ./dist/database/migrate.ts
COPY --from=builder /app/packages/shared ./packages/shared
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/apps/api/package.json ./apps/api/package.json

RUN mkdir -p /var/artifacts
EXPOSE 4000

CMD ["sh", "-c", "node dist/database/migrate.ts && node dist/main.js"]
