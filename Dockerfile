FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN npm install --global esbuild@0.25.12
COPY server/download-api.ts server/downloads.ts server/updates.ts ./server/
RUN mkdir -p dist && esbuild server/download-api.ts --bundle --platform=node --format=esm --packages=external --outfile=dist/server.mjs

FROM node:22-bookworm-slim
ARG APP_BUILD_SHA=unidentified
ENV NODE_ENV=production PORT=3000 APP_BUILD_SHA=${APP_BUILD_SHA}
WORKDIR /app
RUN npm init -y \
    && npm install --omit=dev --no-save --package-lock=false express@4.22.1
COPY --from=build /app/dist/server.mjs ./server.mjs
RUN chown -R node:node /app
USER node
EXPOSE 3000
CMD ["node", "server.mjs"]
