FROM python:3.11-slim

WORKDIR /app

# Install CPU-only PyTorch first to prevent downloading 2GB+ CUDA wheels
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu

COPY backend/ ./
RUN pip install --no-cache-dir -e .

EXPOSE 8000

CMD ["sh", "-c", "alembic upgrade head && uvicorn ragapp.main:app --host 0.0.0.0 --port 8000"]
