import os
import hashlib
import uuid
from typing import List, Dict, Any, Tuple
from pathlib import Path
from PIL import Image
import imagehash

IMAGE_EXTENSIONS = {'.jpg', '.jpeg', '.png', '.gif', '.bmp', '.webp', '.tiff'}

def get_image_files(folder_path: str) -> List[Path]:
    """Get all image files in the top-level directory (non-recursive)."""
    folder = Path(folder_path)
    if not folder.is_dir():
        raise ValueError(f"Directory {folder_path} does not exist.")
    
    image_files = []
    for item in folder.iterdir():
        if item.is_file() and item.suffix.lower() in IMAGE_EXTENSIONS:
            image_files.append(item)
    return image_files

def calculate_md5(file_path: Path) -> str:
    """Calculate MD5 hash of a file."""
    hash_md5 = hashlib.md5()
    with open(file_path, "rb") as f:
        for chunk in iter(lambda: f.read(4096), b""):
            hash_md5.update(chunk)
    return hash_md5.hexdigest()

def get_file_info(file_path: Path, is_duplicate: bool, file_hash: str = "") -> Dict[str, Any]:
    """Return structured metadata about a file."""
    stat = file_path.stat()
    return {
        "path": str(file_path),
        "filename": file_path.name,
        "size": stat.st_size,
        "modified_time": stat.st_mtime,
        "is_duplicate_candidate": is_duplicate,
        "hash": file_hash
    }

def group_and_mark_candidates(groups: Dict[str, List[Path]], hash_mapping: Dict[Path, str] = None) -> List[Dict[str, Any]]:
    """
    Groups files and automatically decides which file is the 'original' and which are duplicates.
    Rules:
    - Sort files in each group: shortest name length first, then oldest modified time first.
    - The first file in the sorted list is considered the 'original' (is_duplicate_candidate = False).
    - All other files in the group are marked as duplicates (is_duplicate_candidate = True).
    """
    result = []
    for group_key, file_paths in groups.items():
        if len(file_paths) <= 1:
            continue
            
        # Sort files:
        # 1. Shortest filename first (originals usually don't have copy suffixes)
        # 2. Oldest modified time first
        # 3. Alphabetical fallback
        sorted_files = sorted(
            file_paths,
            key=lambda p: (len(p.name), p.stat().st_mtime, p.name)
        )
        
        files_metadata = []
        for i, file_path in enumerate(sorted_files):
            # First file is original, others are duplicates
            is_dup = i > 0
            file_hash = hash_mapping.get(file_path, "") if hash_mapping else ""
            files_metadata.append(get_file_info(file_path, is_dup, file_hash))
            
        result.append({
            "id": str(uuid.uuid4()),
            "original_name": sorted_files[0].name,
            "files": files_metadata
        })
        
    return result

def scan_exact_duplicates(folder_path: str) -> List[Dict[str, Any]]:
    """Scan directory and find exact duplicates using MD5 checksum."""
    image_files = get_image_files(folder_path)
    
    hash_groups: Dict[str, List[Path]] = {}
    hash_mapping: Dict[Path, str] = {}
    
    for file_path in image_files:
        try:
            file_hash = calculate_md5(file_path)
            hash_mapping[file_path] = file_hash
            if file_hash not in hash_groups:
                hash_groups[file_hash] = []
            hash_groups[file_hash].append(file_path)
        except Exception:
            continue
            
    return group_and_mark_candidates(hash_groups, hash_mapping)

def scan_name_pattern_duplicates(folder_path: str, suffix: str) -> List[Dict[str, Any]]:
    """
    Scan directory and find duplicate candidates using a file name suffix pattern.
    If 'photo 2.jpg' ends with suffix ' 2', and 'photo.jpg' exists, they are grouped.
    The suffix file ('photo 2.jpg') is pre-selected for deletion.
    """
    if not suffix:
        return []
        
    image_files = get_image_files(folder_path)
    filename_map = {f.name: f for f in image_files}
    
    groups: Dict[str, List[Path]] = {}
    
    for file_path in image_files:
        name_without_ext = file_path.stem
        ext = file_path.suffix
        
        # Check if the stem ends with the suffix
        if name_without_ext.endswith(suffix):
            # Calculate the original file name candidate
            original_stem = name_without_ext[:-len(suffix)]
            original_name = f"{original_stem}{ext}"
            
            # Check if original file actually exists in the directory
            if original_name in filename_map:
                original_path = filename_map[original_name]
                
                # We group them under the original file's name
                group_key = original_name
                if group_key not in groups:
                    groups[group_key] = [original_path]
                
                if file_path not in groups[group_key]:
                    groups[group_key].append(file_path)
                    
    # Format the groups. For name patterns, we explicitly want:
    # Original file (without suffix) -> is_duplicate_candidate = False
    # Suffix file (with suffix) -> is_duplicate_candidate = True
    result = []
    for original_name, file_paths in groups.items():
        files_metadata = []
        for file_path in file_paths:
            # Check if this is the file that ends with the suffix
            is_dup = file_path.stem.endswith(suffix)
            files_metadata.append(get_file_info(file_path, is_dup, ""))
            
        result.append({
            "id": str(uuid.uuid4()),
            "original_name": original_name,
            "files": files_metadata
        })
        
    return result

def scan_perceptual_duplicates(folder_path: str, threshold: int = 5) -> List[Dict[str, Any]]:
    """
    Scan directory and find visually similar photos using perceptual hashing (dhash).
    Threshold is the maximum hamming distance (0-64) for images to be considered duplicate.
    """
    image_files = get_image_files(folder_path)
    
    # Pre-calculate hashes
    hashes: Dict[Path, imagehash.ImageHash] = {}
    hash_mapping: Dict[Path, str] = {}
    
    for file_path in image_files:
        try:
            with Image.open(file_path) as img:
                h = imagehash.dhash(img)
                hashes[file_path] = h
                hash_mapping[file_path] = str(h)
        except Exception:
            # Skip unopenable/corrupt images
            continue
            
    # Group similar images using a simple clustering algorithm
    visited = set()
    groups: Dict[str, List[Path]] = {}
    
    for file_path, img_hash in hashes.items():
        if file_path in visited:
            continue
            
        # Create a new group with this file as seed
        group_id = str(file_path.name)
        groups[group_id] = [file_path]
        visited.add(file_path)
        
        # Look for other files close to this one
        for other_path, other_hash in hashes.items():
            if other_path in visited:
                continue
                
            distance = img_hash - other_hash
            if distance <= threshold:
                groups[group_id].append(other_path)
                visited.add(other_path)
                
    return group_and_mark_candidates(groups, hash_mapping)
