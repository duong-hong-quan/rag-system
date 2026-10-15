FROM python:3.11-slim

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DEFAULT_TIMEOUT=1000 \
    PIP_RETRIES=10

# Install system unicode fonts for PDF generation
RUN apt-get update && apt-get install -y --no-install-recommends \
    fonts-dejavu-core \
    fonts-liberation \
    fonts-noto-cjk \
    && rm -rf /var/lib/apt/lists/*

# Install CPU-only PyTorch first to prevent downloading 2GB+ CUDA wheels
RUN pip install --default-timeout=1000 --retries 10 torch --index-url https://download.pytorch.org/whl/cpu

# Pre-install dependencies by copying only pyproject.toml first (creates cached layer for dependencies)
COPY backend/pyproject.toml /app/
RUN --mount=type=cache,target=/root/.cache/pip \
    mkdir -p /app/src/ragapp && touch /app/src/ragapp/__init__.py && \
    pip install --default-timeout=1000 --retries 10 \
        -i https://mirrors.aliyun.com/pypi/simple/ \
        --extra-index-url https://pypi.org/simple \
        --trusted-host mirrors.aliyun.com \
        -e .

# Copy backend source directory and install package without re-downloading dependencies
COPY backend/ /app/
RUN pip install --no-deps -e .

EXPOSE 8000

CMD ["sh", "-c", "alembic upgrade head && uvicorn ragapp.main:app --host 0.0.0.0 --port 8000"]

