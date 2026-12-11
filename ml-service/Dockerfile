# syntax=docker/dockerfile:1
# Build from repository root:
#   docker build -f ml-service/Dockerfile -t bhoomi-ml-service .

FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PORT=8000

# libgomp1 is required by LightGBM runtime on Debian slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends libgomp1 curl \
  && rm -rf /var/lib/apt/lists/* \
  && addgroup --system --gid 1001 mlgroup \
  && adduser --system --uid 1001 --ingroup mlgroup mluser

WORKDIR /app

COPY ml-service/requirements.txt ./ml-service/requirements.txt
RUN pip install --upgrade pip \
  && pip install -r ./ml-service/requirements.txt

COPY --chown=mluser:mlgroup ml-service ./ml-service
COPY --chown=mluser:mlgroup ml-model ./ml-model

WORKDIR /app/ml-service
USER mluser

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
  CMD curl -fsS http://127.0.0.1:${PORT}/health || exit 1

CMD ["sh", "-c", "exec uvicorn main:app --host 0.0.0.0 --port ${PORT:-8000}"]
