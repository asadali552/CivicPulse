FROM node:22-alpine AS frontend
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html vite.config.js postcss.config.js tailwind.config.js ./
COPY src ./src
COPY public ./public
COPY design/tokens.json ./design/tokens.json
RUN npm run build

FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8000

WORKDIR /app

COPY backend/requirements.txt /app/backend/requirements.txt
RUN pip install --no-cache-dir -r /app/backend/requirements.txt

COPY backend/app /app/backend/app
COPY public /app/public
COPY --from=frontend /app/dist /app/dist
WORKDIR /app/backend
RUN groupadd --system urbanfix && useradd --system --gid urbanfix urbanfix \
    && install -d -o urbanfix -g urbanfix /app/data /app/data/uploads
USER urbanfix

CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT} --no-access-log"]
