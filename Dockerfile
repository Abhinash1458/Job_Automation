# The hosted app in one container: website at /, API at /api (backend/app/site.py).
#   docker build -t jobhunt . && docker run -p 8000:8000 --env-file .env jobhunt
FROM node:20-alpine AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend ./
ENV STATIC_SITE=1 NEXT_PUBLIC_API_URL=/api NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app
COPY backend/requirements.txt backend/requirements-pipeline.txt ./backend/
RUN pip install -r backend/requirements.txt -r backend/requirements-pipeline.txt "psycopg[binary]"
COPY src ./src
COPY data ./data
COPY extension ./extension
COPY backend ./backend
COPY --from=web /web/out ./site
RUN python -c "import shutil; shutil.make_archive('site/jobhunt-extension', 'zip', 'extension')"
# The free host gives 512 MB: fewer downloads at once, and less memory held back.
ENV SITE_DIR=/app/site SCRAPE_WORKERS=6 MALLOC_ARENA_MAX=2
WORKDIR /app/backend
EXPOSE 8000
# One process, so the daily-run scheduler runs once.
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn app.site:site --host 0.0.0.0 --port ${PORT:-8000}"]
