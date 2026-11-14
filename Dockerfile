FROM oven/bun:1.4.4 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

FROM oven/bun:1.4.4
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/server.ts ./server.ts
COPY --from=build /app/public ./public
EXPOSE 3000
CMD ["bun", "server.ts"]
