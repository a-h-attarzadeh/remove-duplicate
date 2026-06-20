FROM docker.arvancloud.ir/python:3.11-slim

WORKDIR /app

# Install compilation tools in case we need them for Pillow or imagehash
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

EXPOSE 8000

# Run with --reload enabled to allow modifications to propagate automatically
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--reload"]
