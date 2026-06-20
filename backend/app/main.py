import os
import io
from pathlib import Path
from typing import List, Optional
from fastapi import FastAPI, HTTPException, Query, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from send2trash import send2trash

from app.config import settings
from app.scanner import (
    scan_exact_duplicates,
    scan_name_pattern_duplicates,
    scan_perceptual_duplicates,
    IMAGE_EXTENSIONS
)

app = FastAPI(
    title="Remove Duplicate Photos API",
    description="Backend API for scanning and trashing duplicate photos.",
    version="1.0.0"
)

# Enable CORS for frontend interface communication
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

class ScanRequest(BaseModel):
    folder_path: str = Field(..., description="Absolute folder path on the host to scan.")
    method: str = Field("exact", description="Scan method: 'exact', 'name_pattern', or 'perceptual'.")
    suffix: Optional[str] = Field(None, description="Suffix pattern to search for (e.g. ' 2', ' - Copy').")
    threshold: Optional[int] = Field(5, description="Hamming distance threshold for perceptual hash (0-64).")

class DeleteRequest(BaseModel):
    paths: List[str] = Field(..., description="List of file paths to move to trash.")

@app.get("/health", status_code=status.HTTP_200_OK)
def health_check():
    """Simple health check endpoint."""
    return {"status": "ok", "host_scan_dir": settings.HOST_SCAN_DIR}

@app.post("/api/scan")
def scan_duplicates(req: ScanRequest):
    """Scan directory and return grouped duplicate photos."""
    folder = Path(req.folder_path)
    if not folder.exists():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"The path '{req.folder_path}' does not exist."
        )
    if not folder.is_dir():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"The path '{req.folder_path}' is not a directory."
        )
        
    try:
        if req.method == "exact":
            groups = scan_exact_duplicates(req.folder_path)
        elif req.method == "name_pattern":
            if not req.suffix:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Suffix pattern is required for naming pattern scanning."
                )
            groups = scan_name_pattern_duplicates(req.folder_path, req.suffix)
        elif req.method == "perceptual":
            # Keep threshold within valid bounds
            threshold = max(0, min(64, req.threshold or 5))
            groups = scan_perceptual_duplicates(req.folder_path, threshold)
        else:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unknown scanning method '{req.method}'."
            )
            
        return {
            "folder_path": req.folder_path,
            "method": req.method,
            "groups_count": len(groups),
            "groups": groups
        }
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(e)
        )

@app.get("/api/thumbnail")
def get_thumbnail(path: str = Query(..., description="Absolute path to the image file.")):
    """Generate and return a lightweight JPEG/PNG thumbnail for previewing images."""
    file_path = Path(path)
    if not file_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="File not found."
        )
    if file_path.suffix.lower() not in IMAGE_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="File is not a supported image format."
        )
        
    try:
        from PIL import Image
        with Image.open(file_path) as img:
            # Resize maintaining aspect ratio
            img.thumbnail((300, 300))
            
            # Save to an in-memory buffer
            img_format = "JPEG"
            mime_type = "image/jpeg"
            
            # Transparent/Palette images should be saved as PNG
            if img.mode in ("RGBA", "P"):
                img_format = "PNG"
                mime_type = "image/png"
                
            buf = io.BytesIO()
            img.save(buf, format=img_format)
            buf.seek(0)
            return StreamingResponse(buf, media_type=mime_type)
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error generating thumbnail: {str(e)}"
        )

@app.post("/api/delete")
def delete_files(req: DeleteRequest):
    """
    Move specified photo files to Trash.
    Falls back to a local folder '.Trash-remove-duplicates' if system trash is unavailable (e.g. inside Docker).
    """
    results = []
    for path_str in req.paths:
        p = Path(path_str)
        if not p.is_file():
            results.append({
                "path": path_str,
                "status": "error",
                "message": "File does not exist or is not a file."
            })
            continue
            
        try:
            # Try trashing via standard system APIs
            send2trash(str(p))
            results.append({
                "path": path_str,
                "status": "success",
                "method": "system_trash"
            })
        except Exception:
            # Fallback to local trash folder inside the scanned directory
            try:
                parent_dir = p.parent
                local_trash = parent_dir / ".Trash-remove-duplicates"
                local_trash.mkdir(exist_ok=True)
                
                target_path = local_trash / p.name
                
                # Resolve file name conflicts in local trash
                counter = 1
                while target_path.exists():
                    target_path = local_trash / f"{p.stem}_{counter}{p.suffix}"
                    counter += 1
                    
                os.rename(p, target_path)
                results.append({
                    "path": path_str,
                    "status": "success",
                    "method": "local_trash",
                    "message": f"Moved to local folder: {local_trash.name}"
                })
            except Exception as e:
                results.append({
                    "path": path_str,
                    "status": "error",
                    "message": f"Failed to trash: {str(e)}"
                })
                
    return {"results": results}

@app.get("/api/browse")
def browse_directory(path: Optional[str] = Query(None)):
    """
    Browse directories on the host filesystem.
    Returns current path, parent path, and a list of subdirectories.
    """
    target_path_str = path if path else settings.HOST_SCAN_DIR
    p = Path(target_path_str)
    
    if not p.exists():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Directory '{target_path_str}' does not exist."
        )
    if not p.is_dir():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Path '{target_path_str}' is not a directory."
        )
        
    directories = []
    try:
        for item in p.iterdir():
            # Skip files, hidden folders, and folders we don't have access to
            if item.is_dir() and not item.name.startswith('.'):
                try:
                    # Quick test to see if we can access/read it
                    list(item.iterdir())
                    directories.append({
                        "name": item.name,
                        "path": str(item)
                    })
                except (PermissionError, OSError):
                    # Skip directories we don't have permission to browse
                    continue
        # Sort alphabetically (case-insensitive)
        directories.sort(key=lambda d: d["name"].lower())
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to read directory content: {str(e)}"
        )
        
    return {
        "current_path": str(p),
        "parent_path": str(p.parent) if p.parent != p else None,
        "directories": directories
    }

