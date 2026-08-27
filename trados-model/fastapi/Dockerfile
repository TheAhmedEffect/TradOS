# ============================================================================
# TradOS FastAPI Risk Engine — Docker Image
# Deploy on Railway: railway.app → New Project → Deploy from GitHub
# ============================================================================

FROM python:3.11-slim

# System deps for numpy/sklearn
RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc g++ && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install Python deps first (cached layer)
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy application code and model files
COPY main.py .
COPY trados_model_v2.pkl .
COPY config_v2.json .

# Railway uses PORT env var
ENV PORT=8000

EXPOSE ${PORT}

# Start uvicorn
CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT}"]
