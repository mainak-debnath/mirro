# One image runs the whole product: the API, realtime server and the built web app.
FROM node:24-slim
RUN corepack enable \
 && apt-get update \
 && apt-get install -y --no-install-recommends python3 ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app

COPY . .
RUN pnpm install --frozen-lockfile && pnpm build

ENV NODE_ENV=production
EXPOSE 4000
# Runs the server and the AI worker side by side; the worker is restarted if it ever stops.
CMD ["sh", "/app/start.sh"]
