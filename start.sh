#!/bin/bash

# Terminate background processes on Ctrl+C
cleanup() {
    echo -e "\nStopping backend and frontend..."
    kill $BACKEND_PID $FRONTEND_PID 2>/dev/null
    exit 0
}
trap cleanup SIGINT SIGTERM EXIT

echo "=================================================="
echo "Starting Remove Duplicate Photos App Locally"
echo "=================================================="

# 1. Setup and Start Backend
echo "--> Setting up Python Backend..."
cd backend

# Create virtualenv if not exists
if [ ! -d ".venv" ]; then
    echo "Creating virtual environment..."
    python3 -m venv .venv
fi

# Activate and install dependencies
source .venv/bin/activate
echo "Installing python packages..."
pip install --quiet -r requirements.txt

# Start backend on port 8000
echo "Launching FastAPI backend on http://localhost:8000..."
python3 -m uvicorn app.main:app --host 127.0.0.1 --port 8000 > /dev/null 2>&1 &
BACKEND_PID=$!

# 2. Setup and Start Frontend
cd ../frontend
echo "--> Starting React frontend..."

# Start Vite dev server on port 3000
npm run dev -- --port 3000 &
FRONTEND_PID=$!

echo "=================================================="
echo "App is ready! Open: http://localhost:3000"
echo "Press Ctrl+C to stop both services."
echo "=================================================="

# Wait for both processes
wait
