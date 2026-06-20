# Remove Duplicate Photos App

A local web application built with **React 18 (Vite 5)** and **Python 3.11 (FastAPI)** to scan directories on your macOS host, identify duplicate photo files, and safely move them to the system Trash.

## Features
- **Visual Folder Chooser:** A custom, interactive filesystem browser modal that allows you to click and choose directories on your Mac without being restricted by browser sandbox limitations.
- **Three Scan Strategies:**
  - **Exact Match:** Byte-for-byte MD5 checksum comparison.
  - **File Suffix Match:** Suffix-based pairing (e.g. `photo.jpg` vs `photo 2.jpg`). Automatically pre-selects the duplicate files ending in the suffix.
  - **Visual Match:** Visual comparison using perceptual hashing (`dhash`). Finds duplicates even if they have been resized, compressed, or renamed.
- **Side-by-Side Comparison:** Premium visual comparison viewer modal comparing the original photo with duplicates.
- **Safe Trashing:** Moves files to the native macOS Trash (`send2trash`). In isolated Docker environments, falls back to moving them to a local `.Trash-remove-duplicates` directory in the scanned folder.
- **Selected Photos Counter:** Clear selection counter displaying the number of files selected and the total reclaimable disk space.

---

## 1. Native Run (Recommended for macOS)

Running natively directly on your Mac provides the best performance, zero-latency scanning, and native integration with the macOS system Trash folder.

### Run with a single command:
In your terminal, execute the launcher script in the root directory:
```bash
./start.sh
```

This script will automatically:
1. Create a Python virtual environment (`.venv`) for the backend.
2. Install Python dependencies (`requirements.txt`).
3. Boot the FastAPI backend on `http://localhost:8000`.
4. Boot the React dev server on `http://localhost:3000`.
5. Gracefully terminate both processes when you press `Ctrl+C`.

Once running, navigate to:
👉 **[http://localhost:3000](http://localhost:3000)**

---

## 2. Running with Docker Compose

The application is structured to run as a single unified service (Nginx serving frontend assets and proxying requests to Uvicorn/FastAPI via Supervisor) inside a multi-stage Docker container. 

The build is configured to use Iranian NPM, PIP, and Debian mirror repositories (`repo.hmirror.ir`) for fast, timeout-free package installations.

1. **Verify Environment Configuration:**
   Verify the `.env` file exists at the root:
   ```ini
   FRONTEND_PORT=3000
   HOST_SCAN_DIR=/Users
   ```
   *Note: `/Users` is mapped so the Docker container can access your Mac profiles and pictures.*

2. **Start the Container:**
   ```bash
   docker-compose up -d --build
   ```

3. **Access the App:**
   Open your browser and navigate to:
   [http://localhost:3000](http://localhost:3000)

---

## Running Tests

To run the Python backend unit tests inside the Docker environment:
```bash
docker-compose run --rm app python -m pytest
```

---

## License
MIT
