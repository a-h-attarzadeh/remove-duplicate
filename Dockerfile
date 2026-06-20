# Combined Dockerfile for Remove Duplicate Photos App
# Multi-stage build: Frontend + Backend in single container

# =============================================================================
# Stage 1: Build Frontend
# =============================================================================
ARG NODE_IMAGE=node:20-alpine
ARG PYTHON_IMAGE=python:3.11-slim

FROM ${NODE_IMAGE} AS frontend-builder

WORKDIR /app/frontend

ENV NODE_ENV=development

# Copy package files and install dependencies
COPY frontend/package*.json ./
ARG NPM_REGISTRY=https://repo.hmirror.ir/npm/
RUN npm config set registry "${NPM_REGISTRY}" && \
    npm config set replace-registry-host always && \
    npm ci --no-audit --no-fund

# Copy source and build
COPY frontend/ ./
ENV NODE_ENV=production
RUN npm run build

# =============================================================================
# Stage 2: Production Image (Backend + Frontend static files)
# =============================================================================
FROM ${PYTHON_IMAGE}

WORKDIR /app

# Set Debian apt mirror (excluding security repos)
ARG APT_MIRROR=repo.hmirror.ir
RUN sed -i "/debian-security/! s/deb.debian.org/${APT_MIRROR}/g" /etc/apt/sources.list.d/debian.sources 2>/dev/null || \
    sed -i "/debian-security/! s/deb.debian.org/${APT_MIRROR}/g" /etc/apt/sources.list 2>/dev/null || true

# Install system dependencies
RUN apt-get update && apt-get install -y --no-install-recommends \
    nginx \
    supervisor \
    curl \
    && rm -rf /var/lib/apt/lists/*

# Copy custom nginx main configuration
COPY nginx-main.conf /etc/nginx/nginx.conf

# Install Python dependencies
COPY backend/requirements.txt ./
ARG PIP_INDEX_URL=https://repo.hmirror.ir/python/simple/
ENV PIP_INDEX_URL=${PIP_INDEX_URL}
RUN pip install --no-cache-dir -r requirements.txt

# Copy backend code
COPY backend/ ./

# Copy built frontend from builder stage
COPY --from=frontend-builder /app/frontend/dist /var/www/html

# Copy nginx configuration
COPY nginx.conf /etc/nginx/sites-available/default

# Copy supervisor configuration
COPY supervisord.conf /etc/supervisor/conf.d/supervisord.conf

# Set environment variables
ENV PYTHONPATH=/app
ENV PYTHONUNBUFFERED=1

# Expose port (Nginx runs on 8080)
EXPOSE 8080

# Start supervisor
CMD ["/usr/bin/supervisord", "-c", "/etc/supervisor/conf.d/supervisord.conf"]
