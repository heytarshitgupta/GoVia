FROM node:20-alpine

WORKDIR /app

ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src ./src
COPY migrations ./migrations
COPY seeds ./seeds

EXPOSE 8000

# Migrations are idempotent and run before the API starts.
CMD ["sh", "-c", "node src/config/migrate.js && node seeds/seed.js && node src/server.js"]
