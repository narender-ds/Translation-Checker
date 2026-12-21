FROM node:24-bookworm

WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
# better-sqlite3 ships prebuilds. npm still runs node-gyp when binding.gyp is present,
# which fails on machines without a C++ toolchain. Skip lifecycle scripts and use the prebuild.
RUN npm ci --ignore-scripts

RUN npx playwright install --with-deps chromium

COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build \
  && mkdir -p /app/data

ENV NODE_ENV=production
ENV DATABASE_PATH=/app/data/audit.db
ENV PORT=3000
ENV PLAYWRIGHT_CHROMIUM_ARGS=--no-sandbox,--disable-dev-shm-usage

EXPOSE 3000
CMD ["sh", "-c", "mkdir -p /app/data && exec npm start"]
