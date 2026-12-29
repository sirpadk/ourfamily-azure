FROM node:24-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-fund --no-audit
COPY bin.mjs tsconfig.json FORMAT.md ./
COPY src ./src
COPY scripts ./scripts
COPY web ./web
COPY starter ./starter
COPY test/fixtures ./test/fixtures
COPY test/study.json ./test/study.json
RUN npm run build
ENV PORT=8820 BIND=0.0.0.0
USER node
EXPOSE 8820
CMD ["node", "bin.mjs", "host", "/archive"]
