FROM node:24-bookworm-slim AS builder
WORKDIR /build/web
COPY web/package*.json ./
RUN npm ci --no-fund --no-audit --legacy-peer-deps
COPY web/ ./
RUN npm run compact
WORKDIR /build/server/ocr
COPY server/ocr/package*.json ./
RUN npm ci --no-audit --ignore-scripts --no-fund
FROM python:3.14-slim-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg libglib2.0-0 && rm -rf /var/lib/apt/lists/* && useradd -m -u 10001 erth
COPY --from=builder /usr/local/bin/node /usr/local/bin/node
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY server/ server/
COPY scripts/install_models.py scripts/
RUN python scripts/install_models.py
COPY --from=builder /build/server/ocr/node_modules server/ocr/node_modules
COPY web/app/ops.json web/app/
COPY --from=builder /build/web/out web/out
RUN ln -s /app/web/out /app/web/public && mkdir /app/data && chown erth /app/data
USER erth
ENV PYTHONUTF8=1 PYTHONDONTWRITEBYTECODE=1
EXPOSE 8755
CMD ["python","-m","uvicorn","server.api:app","--host","0.0.0.0","--port","8755","--no-access-log"]
