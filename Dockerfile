FROM python:3.11-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends git \
    && rm -rf /var/lib/apt/lists/*
COPY pyproject.toml ./
COPY app/__init__.py app/main.py app/contracts.py app/serialization.py ./app/
COPY app/config ./app/config
COPY app/database ./app/database
COPY app/generation ./app/generation
COPY app/data/p02a_profile.json ./app/data/p02a_profile.json
RUN pip install --no-cache-dir .
ENV FPG_DATABASE_PATH=/data/generation.sqlite3
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/ready', timeout=3)" || exit 1
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--no-access-log"]
