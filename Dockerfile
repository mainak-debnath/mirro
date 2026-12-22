# One image runs the whole product: the API, realtime server and the built web app.
FROM node:24-slim
RUN corepack enable
WORKDIR /app

COPY . .
RUN pnpm install --frozen-lockfile && pnpm build

ENV NODE_ENV=production
WORKDIR /app/apps/server
EXPOSE 4000
CMD ["node", "dist/index.js"]
