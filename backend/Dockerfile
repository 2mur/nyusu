FROM python:3.11-slim

# Prevent .pyc files and buffer stdout cleanly in Cloud Run logs
ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

# System audio/phonemizer libraries required by Kokoro-82M + soundfile (OGG/Vorbis)
RUN apt-get update && apt-get install -y --no-install-recommends \
    espeak-ng \
    libsndfile1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install CPU-only PyTorch first so `kokoro` does NOT pull ~2.8 GB of unused NVIDIA CUDA wheels
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu

# Install pipeline Python dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy all 4 pipeline stages
COPY ingest.py inference.py imagegen.py audiogen.py ./
