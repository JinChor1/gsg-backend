# Production image (used by docker-compose.yml and CI). Multi-stage keeps it small.
# Entrypoints (all plain node, production dependencies only):
#   node dist/server.js            API (default CMD)
#   node dist/db/migrate.js        apply drizzle/ migrations (drizzle-orm migrator, no drizzle-kit)
#   node dist/db/seed.cli.js       sample data; add --reset to wipe teachers/classes first
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
# package.json: "type": "module" for dist/*.js. drizzle/: SQL + journal read by dist/db/migrate.js.
COPY package.json ./
COPY drizzle ./drizzle
USER node
EXPOSE 3000
CMD ["node", "dist/server.js"]
