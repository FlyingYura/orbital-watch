FROM node:24-bookworm-slim AS frontend
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY vite.config.js ./
COPY web/ web/
RUN npm run build

FROM python:3.13-slim-bookworm
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt \
 && useradd --create-home --uid 10001 orbital \
 && mkdir /app/.cache && chown orbital:orbital /app/.cache
COPY server.py places.py ./
COPY --from=frontend /build/web/dist/ web/dist/
USER orbital
EXPOSE 8097
HEALTHCHECK --interval=15s --start-period=20s --timeout=5s --retries=4 \
  CMD ["python", "-c", "from urllib.request import urlopen; urlopen('http://127.0.0.1:8097/', timeout=3).close()"]
CMD ["python", "-m", "uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8097"]
