import os
import pytest
from pathlib import Path
from tempfile import TemporaryDirectory
from app.scanner import (
    scan_exact_duplicates,
    scan_name_pattern_duplicates,
)

def test_scan_name_pattern():
    """Verify name pattern scanning groups original and duplicate suffix files correctly."""
    with TemporaryDirectory() as tmpdir:
        tmp_path = Path(tmpdir)
        
        # Create mock image files
        (tmp_path / "photo.jpg").write_text("dummy content 1")
        (tmp_path / "photo 2.jpg").write_text("dummy content 2")
        (tmp_path / "other.jpg").write_text("dummy content 3")
        
        # Perform name pattern scan with suffix ' 2'
        groups = scan_name_pattern_duplicates(tmpdir, " 2")
        
        assert len(groups) == 1
        group = groups[0]
        assert group["original_name"] == "photo.jpg"
        assert len(group["files"]) == 2
        
        # Map filenames to metadata
        files_map = {f["filename"]: f for f in group["files"]}
        
        assert "photo.jpg" in files_map
        assert "photo 2.jpg" in files_map
        
        # Original should NOT be marked for deletion, duplicate suffix file SHOULD be
        assert files_map["photo.jpg"]["is_duplicate_candidate"] is False
        assert files_map["photo 2.jpg"]["is_duplicate_candidate"] is True

def test_scan_exact_duplicates():
    """Verify exact match scans find identical files by MD5 checksum and rank shortest/oldest as original."""
    with TemporaryDirectory() as tmpdir:
        tmp_path = Path(tmpdir)
        
        # Create identical mock image files (same content -> same hash)
        (tmp_path / "image.png").write_text("identical content")
        (tmp_path / "image_copy.png").write_text("identical content")
        (tmp_path / "unique.png").write_text("different content")
        
        # Run scan
        groups = scan_exact_duplicates(tmpdir)
        
        assert len(groups) == 1
        group = groups[0]
        assert len(group["files"]) == 2
        
        # Sorted shortest name first, so 'image.png' is original and 'image_copy.png' is duplicate
        files_map = {f["filename"]: f for f in group["files"]}
        assert files_map["image.png"]["is_duplicate_candidate"] is False
        assert files_map["image_copy.png"]["is_duplicate_candidate"] is True
