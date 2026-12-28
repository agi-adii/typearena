# The race server only. The website is hosted separately (see HOSTING.md).
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY client/package.json client/
COPY shared shared
COPY server server
RUN npm ci --workspace=@typearena/shared --workspace=@typearena/server
RUN npm run build:shared && npm run build:server

FROM node:24-slim
WORKDIR /app
# "Today" on the leaderboard and the daily passage follow this time zone
ENV NODE_ENV=production TZ=Asia/Kolkata
COPY package.json package-lock.json ./
COPY client/package.json client/
COPY shared/package.json shared/
COPY server/package.json server/
RUN npm ci --omit=dev --workspace=@typearena/server
COPY --from=build /app/shared/dist shared/dist
COPY --from=build /app/server/dist server/dist
CMD ["node", "server/dist/index.js"]
