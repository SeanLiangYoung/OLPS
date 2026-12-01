FROM node:24.13-alpine AS app

RUN apk add --no-cache python3 make g++ git ca-certificates

WORKDIR /app

COPY package.json package-lock.json ./
COPY packages ./packages
COPY services ./services
COPY apps ./apps

RUN npm ci \
  && npm run build

ENV NODE_ENV=production

FROM nginx:1.28-alpine AS admin

COPY --from=app /app/apps/admin/dist /usr/share/nginx/html
COPY docker/admin.nginx.conf /etc/nginx/conf.d/default.conf
