import React, { useState, useEffect } from 'react';

function App() {
  const [folderPath, setFolderPath] = useState('');
  const [scanMethod, setScanMethod] = useState('exact'); // 'exact', 'name_pattern', 'perceptual'
  const [suffix, setSuffix] = useState(' 2');
  const [threshold, setThreshold] = useState(5);
  
  const [scanning, setScanning] = useState(false);
  const [results, setResults] = useState(null);
  const [selectedFiles, setSelectedFiles] = useState({}); // { [path]: boolean }
  const [error, setError] = useState(null);
  
  // Modals and dialogs
  const [compareGroup, setCompareGroup] = useState(null);
  const [compareRightIndex, setCompareRightIndex] = useState(1); // Index of file shown on the right side
  const [showConfirmDelete, setShowConfirmDelete] = useState(false);
  const [deleteInProgress, setDeleteInProgress] = useState(false);
  const [deleteSummary, setDeleteSummary] = useState(null);

  // Directory browser states
  const [showBrowser, setShowBrowser] = useState(false);
  const [browserData, setBrowserData] = useState(null);
  const [browserLoading, setBrowserLoading] = useState(false);
  const [browserError, setBrowserError] = useState(null);

  // Initialize folderPath to a standard default helper if available
  useEffect(() => {
    // A helpful placeholder
    setFolderPath('/Users/');
  }, []);

  const fetchBrowse = async (path) => {
    setBrowserLoading(true);
    setBrowserError(null);
    try {
      const response = await fetch(`/api/browse?path=${encodeURIComponent(path)}`);
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.detail || 'Failed to read directory.');
      }
      setBrowserData(data);
    } catch (err) {
      setBrowserError(err.message);
    } finally {
      setBrowserLoading(false);
    }
  };

  const openBrowser = () => {
    setShowBrowser(true);
    fetchBrowse(folderPath || '/Users');
  };

  const closeBrowser = () => {
    setShowBrowser(false);
    setBrowserError(null);
  };

  const selectBrowserFolder = () => {
    if (browserData) {
      setFolderPath(browserData.current_path);
    }
    setShowBrowser(false);
  };

  const handleScan = async (e) => {
    e.preventDefault();
    if (!folderPath.trim()) {
      setError('Please provide a folder path.');
      return;
    }
    
    setScanning(true);
    setError(null);
    setResults(null);
    setSelectedFiles({});
    
    try {
      const response = await fetch('/api/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          folder_path: folderPath.trim(),
          method: scanMethod,
          suffix: scanMethod === 'name_pattern' ? suffix : null,
          threshold: scanMethod === 'perceptual' ? Number(threshold) : null,
        }),
      });
      
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.detail || 'Failed to complete scan.');
      }
      
      setResults(data);
      
      // Automatically pre-select files marked as duplicate candidates
      const initialSelection = {};
      data.groups.forEach(group => {
        group.files.forEach(file => {
          if (file.is_duplicate_candidate) {
            initialSelection[file.path] = true;
          }
        });
      });
      setSelectedFiles(initialSelection);
      
    } catch (err) {
      setError(err.message);
    } finally {
      setScanning(false);
    }
  };

  const handleToggleFile = (path) => {
    setSelectedFiles(prev => ({
      ...prev,
      [path]: !prev[path]
    }));
  };

  // Select/Deselect all duplicates in a specific group
  const handleToggleGroupDuplicates = (group, select) => {
    setSelectedFiles(prev => {
      const updated = { ...prev };
      group.files.forEach(file => {
        if (file.is_duplicate_candidate) {
          if (select) {
            updated[file.path] = true;
          } else {
            delete updated[file.path];
          }
        }
      });
      return updated;
    });
  };

  // Toggle everything in a group (including original)
  const handleToggleGroupAll = (group, select) => {
    setSelectedFiles(prev => {
      const updated = { ...prev };
      group.files.forEach(file => {
        if (select) {
          updated[file.path] = true;
        } else {
          delete updated[file.path];
        }
      });
      return updated;
    });
  };

  // Global actions
  const handleSelectAllDuplicates = () => {
    if (!results) return;
    setSelectedFiles(prev => {
      const updated = { ...prev };
      results.groups.forEach(group => {
        group.files.forEach(file => {
          if (file.is_duplicate_candidate) {
            updated[file.path] = true;
          }
        });
      });
      return updated;
    });
  };

  const handleDeselectAll = () => {
    setSelectedFiles({});
  };

  // Execute Deletion
  const handleDeleteSelected = async () => {
    const pathsToDelete = Object.keys(selectedFiles).filter(path => selectedFiles[path]);
    if (pathsToDelete.length === 0) return;
    
    setDeleteInProgress(true);
    try {
      const response = await fetch('/api/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paths: pathsToDelete }),
      });
      
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.detail || 'Failed to delete files.');
      }
      
      setDeleteSummary(data.results);
      setShowConfirmDelete(false);
      
      // Update local state by removing successfully deleted files
      const successPaths = new Set(
        data.results
          .filter(r => r.status === 'success')
          .map(r => r.path)
      );
      
      // Clean up selection state
      setSelectedFiles(prev => {
        const updated = { ...prev };
        successPaths.forEach(p => delete updated[p]);
        return updated;
      });
      
      // Clean up results groups
      setResults(prev => {
        if (!prev) return null;
        
        const updatedGroups = prev.groups.map(group => {
          // Keep files that were NOT deleted
          const remainingFiles = group.files.filter(f => !successPaths.has(f.path));
          return {
            ...group,
            files: remainingFiles
          };
        }).filter(group => {
          // Only keep groups that still have at least 2 files (otherwise it's no longer a duplicate group)
          return group.files.length > 1;
        });
        
        return {
          ...prev,
          groups_count: updatedGroups.length,
          groups: updatedGroups
        };
      });
      
    } catch (err) {
      setError(err.message);
    } finally {
      setDeleteInProgress(false);
    }
  };

  // Helpers
  const formatBytes = (bytes) => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  const formatDate = (timestamp) => {
    return new Date(timestamp * 1000).toLocaleString();
  };

  const selectedCount = Object.keys(selectedFiles).filter(path => selectedFiles[path]).length;
  
  // Calculate total size of selected files
  let selectedSize = 0;
  if (results) {
    results.groups.forEach(group => {
      group.files.forEach(file => {
        if (selectedFiles[file.path]) {
          selectedSize += file.size;
        }
      });
    });
  }

  // Comparison viewer controls
  const openCompareModal = (group) => {
    setCompareGroup(group);
    setCompareRightIndex(1); // Default to the first duplicate candidate (index 1)
  };

  const closeCompareModal = () => {
    setCompareGroup(null);
  };

  return (
    <div className="app-container">
      <header className="app-header">
        <h1>Remove Duplicate Photos</h1>
        <p>Clean up storage by finding and trashing duplicate files on your Mac</p>
      </header>

      {/* Settings & Scan Controls Panel */}
      <section className="panel">
        <form onSubmit={handleScan}>
          <div className="input-group">
            <label htmlFor="folderPath">Folder Path</label>
            <div className="input-row">
              <input
                id="folderPath"
                type="text"
                className="text-input"
                value={folderPath}
                onChange={(e) => setFolderPath(e.target.value)}
                placeholder="e.g. /Users/username/Pictures/Vacation"
                required
              />
              <button 
                type="button" 
                className="btn" 
                style={{ background: 'var(--bg-tertiary)', border: '1px solid var(--border-color)', minWidth: '110px' }}
                onClick={openBrowser}
              >
                📁 Choose...
              </button>
            </div>
          </div>

          <div className="input-group">
            <label>Scan Strategy</label>
            <div className="options-grid">
              <div 
                className={`option-card ${scanMethod === 'exact' ? 'selected' : ''}`}
                onClick={() => setScanMethod('exact')}
              >
                <div className="option-card-header">
                  <input 
                    type="radio" 
                    name="scanMethod" 
                    checked={scanMethod === 'exact'} 
                    readOnly 
                  />
                  <span className="option-card-title">Exact Match</span>
                </div>
                <p className="option-card-desc">Finds files with identical byte content (MD5 Checksum). Fast and 100% accurate.</p>
              </div>

              <div 
                className={`option-card ${scanMethod === 'name_pattern' ? 'selected' : ''}`}
                onClick={() => setScanMethod('name_pattern')}
              >
                <div className="option-card-header">
                  <input 
                    type="radio" 
                    name="scanMethod" 
                    checked={scanMethod === 'name_pattern'} 
                    readOnly 
                  />
                  <span className="option-card-title">File Suffix Match</span>
                </div>
                <p className="option-card-desc">Matches files ending in specific patterns (e.g. ending in ' 2'). Pre-selects duplicates.</p>
              </div>

              <div 
                className={`option-card ${scanMethod === 'perceptual' ? 'selected' : ''}`}
                onClick={() => setScanMethod('perceptual')}
              >
                <div className="option-card-header">
                  <input 
                    type="radio" 
                    name="scanMethod" 
                    checked={scanMethod === 'perceptual'} 
                    readOnly 
                  />
                  <span className="option-card-title">Visual Match</span>
                </div>
                <p className="option-card-desc">Finds visually similar/identical photos using perceptual hashing (looks past file size, format or renaming).</p>
              </div>
            </div>
          </div>

          {/* Conditional Options */}
          {scanMethod === 'name_pattern' && (
            <div className="sub-panel">
              <div className="input-group" style={{ marginBottom: 0 }}>
                <label htmlFor="suffix">Name Suffix Pattern (searched at end of file stem)</label>
                <input
                  id="suffix"
                  type="text"
                  className="text-input"
                  value={suffix}
                  onChange={(e) => setSuffix(e.target.value)}
                  placeholder="e.g. ' 2' or ' - Copy'"
                  style={{ maxWidth: '300px' }}
                />
              </div>
            </div>
          )}

          {scanMethod === 'perceptual' && (
            <div className="sub-panel">
              <div className="input-group" style={{ marginBottom: 0 }}>
                <label htmlFor="threshold">Similarity Threshold: {threshold} (hamming distance, lower means more identical)</label>
                <input
                  id="threshold"
                  type="range"
                  min="0"
                  max="20"
                  value={threshold}
                  onChange={(e) => setThreshold(e.target.value)}
                  style={{ maxWidth: '300px', accentColor: 'var(--accent-primary)' }}
                />
              </div>
            </div>
          )}

          <div className="action-bar">
            <button type="submit" className="btn btn-primary" disabled={scanning}>
              {scanning ? (
                <>
                  <div className="spinner" style={{ width: '18px', height: '18px', borderWidth: '2.5px' }}></div>
                  Scanning Folder...
                </>
              ) : 'Scan for Duplicates'}
            </button>
          </div>
        </form>
      </section>

      {/* Error Message */}
      {error && (
        <div className="alert alert-error">
          <svg viewBox="0 0 24 24" width="24" height="24" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
          <div>
            <strong>Error:</strong> {error}
          </div>
        </div>
      )}

      {/* Delete Summary Feedback */}
      {deleteSummary && (
        <div className="alert alert-warning" style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.5rem' }}>
            <svg viewBox="0 0 24 24" width="24" height="24" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>
            <strong>Trashing Complete</strong>
          </div>
          <ul style={{ paddingLeft: '1.5rem', fontSize: '0.9rem', listStyleType: 'disc' }}>
            {deleteSummary.map((item, i) => (
              <li key={i}>
                {item.filename || item.path.split('/').pop()}: {item.status === 'success' ? (
                  <span style={{ color: 'var(--accent-success)' }}>
                    Moved to trash ({item.method === 'system_trash' ? 'System Trash' : 'Local folder'})
                  </span>
                ) : (
                  <span style={{ color: 'var(--accent-danger)' }}>Error: {item.message}</span>
                )}
              </li>
            ))}
          </ul>
          <button 
            className="btn" 
            style={{ padding: '0.25rem 0.5rem', fontSize: '0.8rem', marginTop: '0.75rem', border: '1px solid var(--border-color)', background: 'var(--bg-tertiary)' }}
            onClick={() => setDeleteSummary(null)}
          >
            Clear Notification
          </button>
        </div>
      )}

      {/* Results Header Info */}
      {results && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
          <h2>Scan Results ({results.groups_count} groups found)</h2>
          <div style={{ display: 'flex', gap: '0.75rem' }}>
            <button className="btn" style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }} onClick={handleSelectAllDuplicates}>
              Select All Duplicates
            </button>
            <button className="btn" style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }} onClick={handleDeselectAll}>
              Clear Selections
            </button>
          </div>
        </div>
      )}

      {/* Grouped Lists */}
      <main className="results-container">
        {scanning && (
          <div className="spinner-container">
            <div className="spinner"></div>
            <p>Scanning directory. Reading files and calculating hashes...</p>
          </div>
        )}

        {results && results.groups.length === 0 && (
          <div className="empty-state">
            <svg viewBox="0 0 24 24" width="48" height="48" stroke="var(--text-secondary)" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" style={{ marginBottom: '1rem' }}><circle cx="12" cy="12" r="10"></circle><path d="M8 14s1.5 2 4 2 4-2 4-2"></path><line x1="9" y1="9" x2="9.01" y2="9"></line><line x1="15" y1="9" x2="15.01" y2="9"></line></svg>
            <h3>No duplicate photos found</h3>
            <p>Try matching with another scanning strategy or double check the folder path.</p>
          </div>
        )}

        {results && results.groups.map((group) => {
          // Count how many files in this group are checked
          const groupCheckedCount = group.files.filter(f => selectedFiles[f.path]).length;
          const totalFiles = group.files.length;
          
          return (
            <div key={group.id} className="group-card">
              <div className="group-header">
                <div>
                  <h3 className="group-title">Group: {group.original_name}</h3>
                  <span className="group-info">
                    {totalFiles} similar files | {groupCheckedCount} selected for deletion
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
                  <button 
                    className="btn" 
                    style={{ padding: '0.4rem 0.8rem', fontSize: '0.85rem', background: 'var(--bg-tertiary)', border: '1px solid var(--border-color)' }}
                    onClick={() => openCompareModal(group)}
                  >
                    Compare Side-by-Side
                  </button>
                  <button 
                    className="btn" 
                    style={{ padding: '0.4rem 0.8rem', fontSize: '0.85rem', background: 'var(--bg-tertiary)', border: '1px solid var(--border-color)' }}
                    onClick={() => handleToggleGroupDuplicates(group, groupCheckedCount === 0)}
                  >
                    {groupCheckedCount > 0 ? 'Deselect Duplicates' : 'Select Duplicates'}
                  </button>
                </div>
              </div>

              <div className="photos-grid">
                {group.files.map((file) => {
                  const isChecked = !!selectedFiles[file.path];
                  return (
                    <div 
                      key={file.path} 
                      className={`photo-card ${file.is_duplicate_candidate ? 'is-dup' : ''} ${isChecked ? 'selected-to-delete' : ''}`}
                    >
                      {/* Checkbox Overlay */}
                      <div className="photo-select-overlay" onClick={() => handleToggleFile(file.path)}>
                        <div className={`custom-checkbox ${isChecked ? (file.is_duplicate_candidate ? 'checked' : 'original-checked') : ''}`}>
                          <svg viewBox="0 0 24 24">
                            <polyline points="20 6 9 17 4 12"></polyline>
                          </svg>
                        </div>
                      </div>

                      {/* Image Thumbnail */}
                      <div className="photo-card-preview" onClick={() => handleToggleFile(file.path)}>
                        <img 
                          src={`/api/thumbnail?path=${encodeURIComponent(file.path)}`} 
                          alt={file.filename}
                          loading="lazy"
                        />
                      </div>

                      {/* Badge indicating original vs duplicate candidate */}
                      {file.is_duplicate_candidate ? (
                        <span className="badge badge-dup">Duplicate Suffix</span>
                      ) : (
                        <span className="badge badge-original">Original Candidate</span>
                      )}

                      {/* File Metadata details */}
                      <div className="photo-details">
                        <span className="photo-filename" title={file.path}>{file.filename}</span>
                        <div className="photo-meta-item">
                          <span>Size:</span>
                          <strong>{formatBytes(file.size)}</strong>
                        </div>
                        <div className="photo-meta-item">
                          <span>Modified:</span>
                          <span>{formatDate(file.modified_time)}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </main>

      {/* Sticky Bulk Action Bar */}
      {selectedCount > 0 && (
        <div className="bulk-action-bar">
          <div className="bulk-info">
            <span className="bulk-count">{selectedCount} photo{selectedCount > 1 ? 's' : ''} selected</span>
            <span className="bulk-size">Reclaimable space: {formatBytes(selectedSize)}</span>
          </div>
          <div style={{ display: 'flex', gap: '1rem' }}>
            <button className="btn" style={{ background: 'transparent', border: '1px solid var(--border-color)' }} onClick={handleDeselectAll}>
              Cancel
            </button>
            <button className="btn btn-danger" onClick={() => setShowConfirmDelete(true)}>
              Trash Selected
            </button>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      {showConfirmDelete && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ maxWidth: '500px' }}>
            <div className="modal-header">
              <h3>Confirm Safe Trash</h3>
              <button className="modal-close" onClick={() => setShowConfirmDelete(false)}>&times;</button>
            </div>
            <div className="modal-body">
              <p>Are you sure you want to move <strong>{selectedCount}</strong> selected file{selectedCount > 1 ? 's' : ''} ({formatBytes(selectedSize)}) to the system Trash?</p>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                If the system trash is unavailable inside the container, they will be moved to a <code>.Trash-remove-duplicates</code> directory in the same folder where they can be recovered.
              </p>
            </div>
            <div className="modal-header" style={{ borderBottom: 'none', borderTop: '1px solid var(--border-color)', justifyContent: 'flex-end', gap: '1rem' }}>
              <button className="btn" style={{ background: 'var(--bg-tertiary)' }} onClick={() => setShowConfirmDelete(false)}>
                Cancel
              </button>
              <button className="btn btn-danger" onClick={handleDeleteSelected} disabled={deleteInProgress}>
                {deleteInProgress ? 'Trashing...' : 'Move to Trash'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Side-by-Side Comparison Modal */}
      {compareGroup && (
        <div className="modal-overlay">
          <div className="modal-content">
            <div className="modal-header">
              <h3>Compare Photos: {compareGroup.original_name}</h3>
              <button className="modal-close" onClick={closeCompareModal}>&times;</button>
            </div>
            <div className="modal-body">
              <div className="compare-container">
                {/* Left Pane (Original File - Index 0) */}
                <div className="compare-pane">
                  <div style={{ padding: '0.5rem 1rem', background: 'var(--accent-primary)', color: 'white', fontWeight: 'bold', display: 'flex', justifyContent: 'space-between' }}>
                    <span>Original Candidate</span>
                    <input 
                      type="checkbox" 
                      checked={!!selectedFiles[compareGroup.files[0].path]} 
                      onChange={() => handleToggleFile(compareGroup.files[0].path)} 
                      style={{ accentColor: 'var(--accent-primary)', scale: '1.2', cursor: 'pointer' }}
                    />
                  </div>
                  <div className="compare-image-box">
                    <img 
                      src={`/api/thumbnail?path=${encodeURIComponent(compareGroup.files[0].path)}`} 
                      alt="Original" 
                    />
                  </div>
                  <div className="compare-pane-details">
                    <p style={{ fontWeight: 'bold', wordBreak: 'break-all' }}>{compareGroup.files[0].filename}</p>
                    <p style={{ color: 'var(--text-secondary)' }}>Size: {formatBytes(compareGroup.files[0].size)}</p>
                    <p style={{ color: 'var(--text-secondary)' }}>Modified: {formatDate(compareGroup.files[0].modified_time)}</p>
                  </div>
                </div>

                {/* Right Pane (Selectable Duplicate File) */}
                {compareGroup.files.length > 1 && (
                  <div className="compare-pane">
                    <div style={{ 
                      padding: '0.5rem 1rem', 
                      background: 'var(--accent-danger)', 
                      color: 'white', 
                      fontWeight: 'bold', 
                      display: 'flex', 
                      justifyContent: 'space-between',
                      alignItems: 'center' 
                    }}>
                      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                        <span>Duplicate Candidate</span>
                        {compareGroup.files.length > 2 && (
                          <select 
                            value={compareRightIndex} 
                            onChange={(e) => setCompareRightIndex(Number(e.target.value))}
                            style={{ 
                              background: 'rgba(0,0,0,0.3)', 
                              color: 'white', 
                              border: '1px solid rgba(255,255,255,0.3)', 
                              padding: '2px 5px',
                              borderRadius: '4px',
                              cursor: 'pointer'
                            }}
                          >
                            {compareGroup.files.map((file, idx) => {
                              if (idx === 0) return null; // Skip original
                              return (
                                <option key={file.path} value={idx} style={{ color: 'black' }}>
                                  File #{idx}: {file.filename.substring(0, 15)}...
                                </option>
                              );
                            })}
                          </select>
                        )}
                      </div>
                      <input 
                        type="checkbox" 
                        checked={!!selectedFiles[compareGroup.files[compareRightIndex].path]} 
                        onChange={() => handleToggleFile(compareGroup.files[compareRightIndex].path)} 
                        style={{ accentColor: 'var(--accent-danger)', scale: '1.2', cursor: 'pointer' }}
                      />
                    </div>
                    <div className="compare-image-box">
                      <img 
                        src={`/api/thumbnail?path=${encodeURIComponent(compareGroup.files[compareRightIndex].path)}`} 
                        alt="Duplicate" 
                      />
                    </div>
                    <div className="compare-pane-details">
                      <p style={{ fontWeight: 'bold', wordBreak: 'break-all' }}>{compareGroup.files[compareRightIndex].filename}</p>
                      <p style={{ color: 'var(--text-secondary)' }}>Size: {formatBytes(compareGroup.files[compareRightIndex].size)}</p>
                      <p style={{ color: 'var(--text-secondary)' }}>Modified: {formatDate(compareGroup.files[compareRightIndex].modified_time)}</p>
                    </div>
                  </div>
                )}
              </div>
            </div>
            <div className="modal-header" style={{ borderBottom: 'none', borderTop: '1px solid var(--border-color)', justifyContent: 'flex-end' }}>
              <button className="btn btn-primary" onClick={closeCompareModal}>
                Done Comparing
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Directory Browser Modal */}
      {showBrowser && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ maxWidth: '600px', height: '80vh' }}>
            <div className="modal-header">
              <h3>Choose Folder</h3>
              <button className="modal-close" onClick={closeBrowser}>&times;</button>
            </div>
            
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', flexGrow: 1, overflow: 'hidden', padding: '1rem' }}>
              <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
                <input 
                  type="text" 
                  className="text-input" 
                  value={browserData ? browserData.current_path : ''}
                  onChange={(e) => fetchBrowse(e.target.value)}
                  placeholder="Path"
                  style={{ flexGrow: 1, padding: '0.5rem' }}
                />
                {browserData && browserData.parent_path && (
                  <button 
                    type="button" 
                    className="btn" 
                    style={{ padding: '0.5rem 1rem', background: 'var(--bg-tertiary)', border: '1px solid var(--border-color)' }}
                    onClick={() => fetchBrowse(browserData.parent_path)}
                    title="Go Up One Level"
                  >
                    ⬆️ Up
                  </button>
                )}
              </div>

              {browserError && (
                <div className="alert alert-error" style={{ padding: '0.5rem 1rem', marginBottom: '1rem' }}>
                  <span>{browserError}</span>
                </div>
              )}

              <div style={{ flexGrow: 1, overflowY: 'auto', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', background: 'var(--bg-tertiary)', padding: '0.5rem' }}>
                {browserLoading ? (
                  <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100%' }}>
                    <div className="spinner" style={{ width: '30px', height: '30px' }}></div>
                  </div>
                ) : browserData && browserData.directories.length === 0 ? (
                  <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100%', color: 'var(--text-muted)' }}>
                    No subdirectories found
                  </div>
                ) : (
                  <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                    {browserData && browserData.directories.map((dir) => (
                      <li 
                        key={dir.path}
                        onClick={() => fetchBrowse(dir.path)}
                        style={{ 
                          display: 'flex', 
                          alignItems: 'center', 
                          gap: '0.75rem', 
                          padding: '0.75rem 1rem', 
                          cursor: 'pointer', 
                          borderRadius: 'var(--radius-sm)',
                          transition: 'background var(--transition-fast)'
                        }}
                        onMouseEnter={(e) => e.currentTarget.style.background = 'var(--accent-primary-light)'}
                        onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                      >
                        <span style={{ fontSize: '1.25rem' }}>📁</span>
                        <span style={{ fontWeight: '500', color: 'var(--text-primary)' }}>{dir.name}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div className="modal-header" style={{ borderBottom: 'none', borderTop: '1px solid var(--border-color)', justifyContent: 'flex-end', gap: '1rem', padding: '1rem' }}>
              <button type="button" className="btn" style={{ background: 'var(--bg-tertiary)' }} onClick={closeBrowser}>
                Cancel
              </button>
              <button 
                type="button" 
                className="btn btn-primary" 
                onClick={selectBrowserFolder}
                disabled={!browserData}
              >
                Select Folder
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
