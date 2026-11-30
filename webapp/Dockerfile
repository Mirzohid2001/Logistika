# Logivo Telegram Mini App: build with Node, serve with nginx.
# nginx also proxies /api/ and /ws/ to the Django service, so the Mini App and the
# API share one origin (no CORS) — see nginx.conf and DEPLOY.md.

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
# --legacy-peer-deps: works around an npm resolver crash on the test tooling peers.
RUN npm ci --legacy-peer-deps
COPY . .
# Leave VITE_API_BASE_URL empty: the API is reached through this nginx on the same origin.
ARG VITE_API_BASE_URL=
ARG VITE_TELEGRAM_BOT=logivo_bot
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL VITE_TELEGRAM_BOT=$VITE_TELEGRAM_BOT
RUN npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1/healthz || exit 1
