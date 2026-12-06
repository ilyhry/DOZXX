import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Download,
  ImagePlus,
  Link2,
  Plus,
  Star,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { auth, isVerifiedOwner } from '../lib/firebase';
import { uploadImageAsset } from '../lib/storageService';
import {
  formatBytes,
  parseCsvTokens,
  SCHEMA_LIMITS,
  validateImageFile,
} from '../lib/validation';
import {
  addColumnToRow,
  createImageRecord,
  createPage,
  createRowWithDefaultColumn,
} from '../services/galleryService';
import {
  DEFAULT_CATEGORIES,
  SPECIAL_ROW_LABELS,
  type CustomFieldDef,
  type GalleryColumn,
  type GalleryPage,
  type GalleryRow,
  type TaxonomyItem,
} from '../types/gallery';

interface QueuedUpload {
  id: string;
  source: 'file' | 'url';
  file?: File;
  remoteUrl?: string;
  previewUrl: string;
  title: string;
  description: string;
  category: string;
  tagsText: string;
  keywordsText: string;
  customValues: Record<string, string>;
  uploadDate: string;
  progress: number;
  status: 'queued' | 'uploading' | 'done' | 'error';
  error?: string;
}

interface ImageUploaderModalProps {
  open: boolean;
  pages: GalleryPage[];
  rows: GalleryRow[];
  columns: GalleryColumn[];
  taxonomies: TaxonomyItem[];
  customFields: CustomFieldDef[];
  presetPlacement?: { pageId: string; rowId: string; columnId: string } | null;
  initialFiles?: File[] | null;
  onClose: () => void;
}

export function ImageUploaderModal({
  open,
  pages,
  rows,
  columns,
  taxonomies,
  customFields,
  presetPlacement,
  initialFiles,
  onClose,
}: ImageUploaderModalProps) {
  const [pageId, setPageId] = useState('');
  const [rowId, setRowId] = useState('');
  const [columnId, setColumnId] = useState('');
  const [selectedSpecialRows, setSelectedSpecialRows] = useState<string[]>([]);
  const [queue, setQueue] = useState<QueuedUpload[]>([]);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  // Add-by-URL input state
  const [addMode, setAddMode] = useState<'device' | 'url'>('device');
  const [urlInput, setUrlInput] = useState('');
  const [urlTitleInput, setUrlTitleInput] = useState('');

  // Quick-create page/row state when owner wants to create destination inline
  const [showQuickPlace, setShowQuickPlace] = useState(false);
  const [quickPageName, setQuickPageName] = useState('');
  const [quickRowName, setQuickRowName] = useState('');
  const [creatingPlace, setCreatingPlace] = useState(false);

  const wasOpenRef = useRef(false);
  const queueRef = useRef<QueuedUpload[]>([]);
  queueRef.current = queue;

  const categoryOptions = useMemo(
    () =>
      Array.from(
        new Set([
          ...DEFAULT_CATEGORIES,
          ...taxonomies.filter((t) => t.kind === 'category').map((t) => t.name),
        ]),
      ),
    [taxonomies],
  );

  const specialRows = useMemo(
    () => rows.filter((r) => r.rowType !== 'standard'),
    [rows],
  );

  // Initialize placement ONLY when modal opens (never clobber user/quick-create selection when rows/columns update)
  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      setValidationError(null);
      const nextPageId = presetPlacement?.pageId || pages[0]?.id || '';
      const nextRowId =
        presetPlacement?.rowId ||
        rows.find((r) => r.pageId === nextPageId)?.id ||
        '';
      const nextColId =
        presetPlacement?.columnId ||
        columns.find((c) => c.rowId === nextRowId)?.id ||
        '';
      setPageId(nextPageId);
      setRowId(nextRowId);
      setColumnId(nextColId);
    }
  }, [open, presetPlacement, pages, rows, columns]);

  // Fill empty page/row/column slots reactively as Firestore data arrives, without overwriting existing selections
  useEffect(() => {
    if (!open) return;
    if (!pageId && pages[0]) {
      setPageId(pages[0].id);
      return;
    }
    if (pageId && !rowId) {
      const firstRow = rows.find((r) => r.pageId === pageId);
      if (firstRow) {
        setRowId(firstRow.id);
        const firstCol = columns.find((c) => c.rowId === firstRow.id);
        if (firstCol) setColumnId(firstCol.id);
      }
      return;
    }
    if (rowId && !columnId) {
      const firstCol = columns.find((c) => c.rowId === rowId);
      if (firstCol) setColumnId(firstCol.id);
    }
  }, [open, pages, rows, columns, pageId, rowId, columnId]);

  const queueFiles = (files: File[]) => {
    if (files.length === 0) return;
    setValidationError(null);
    const today = new Date().toISOString().slice(0, 10);
    const nextItems: QueuedUpload[] = [];
    const errors: string[] = [];

    files.forEach((file) => {
      const err = validateImageFile(file);
      if (err) {
        errors.push(err);
        return;
      }
      const baseTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      nextItems.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        source: 'file',
        file,
        previewUrl: URL.createObjectURL(file),
        title: (baseTitle || 'Untitled').slice(0, SCHEMA_LIMITS.IMAGE_TITLE_MAX),
        description: '',
        category: categoryOptions[0] || 'work',
        tagsText: '',
        keywordsText: '',
        customValues: {},
        uploadDate: today,
        progress: 0,
        status: 'queued',
      });
    });

    if (errors.length > 0) {
      setValidationError(errors.join(' '));
    }
    if (nextItems.length > 0) {
      setQueue((prev) => [...prev, ...nextItems]);
    }
  };

  useEffect(() => {
    if (open && initialFiles && initialFiles.length > 0) {
      queueFiles(initialFiles);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialFiles]);

  // Clipboard paste support inside modal
  useEffect(() => {
    if (!open) return;
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const pastedFiles: File[] = [];
      for (const item of Array.from(items)) {
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) pastedFiles.push(f);
        }
      }
      if (pastedFiles.length > 0) {
        e.preventDefault();
        queueFiles(pastedFiles);
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, categoryOptions]);

  useEffect(() => {
    return () => {
      queueRef.current.forEach((q) => {
        if (q.source === 'file') URL.revokeObjectURL(q.previewUrl);
      });
    };
  }, []);

  if (!open) return null;

  const pageRows = rows.filter((r) => r.pageId === pageId);
  const rowCols = columns.filter((c) => c.rowId === rowId);
  const selectedPage = pages.find((p) => p.id === pageId);

  const handleAddImageUrl = (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    const trimmed = urlInput.trim();
    const isValidExternal = /^https?:\/\/.+/i.test(trimmed) || trimmed.startsWith('/api/files/');
    if (!isValidExternal || trimmed.length > SCHEMA_LIMITS.URL_MAX) {
      setValidationError('Please enter a valid http:// or https:// image URL.');
      return;
    }
    const today = new Date().toISOString().slice(0, 10);
    const derivedName =
      urlTitleInput.trim() ||
      trimmed
        .split('/')
        .pop()
        ?.split('?')[0]
        ?.replace(/\.[^.]+$/, '')
        ?.replace(/[_-]+/g, ' ') ||
      'Linked Image';

    setQueue((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        source: 'url',
        remoteUrl: trimmed,
        previewUrl: trimmed,
        title: derivedName.slice(0, SCHEMA_LIMITS.IMAGE_TITLE_MAX),
        description: '',
        category: categoryOptions[0] || 'work',
        tagsText: '',
        keywordsText: '',
        customValues: {},
        uploadDate: today,
        progress: 0,
        status: 'queued',
      },
    ]);
    setUrlInput('');
    setUrlTitleInput('');
  };

  const handleQuickCreatePlacement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickPageName.trim() && !pageId) return;
    setCreatingPlace(true);
    setValidationError(null);
    try {
      let targetPage = selectedPage;
      let targetPageId = pageId;

      if (!targetPage || quickPageName.trim()) {
        const title = quickPageName.trim() || 'Gallery';
        targetPageId = await createPage({
          title,
          customTitle: title,
          order: pages.length,
          isVisible: true,
        });
        targetPage = {
          id: targetPageId,
          title,
          customTitle: title,
          slug: title.toLowerCase(),
          order: pages.length,
          isVisible: true,
          backgroundType: 'inherit',
          backgroundValue: '',
          backgroundOverlayOpacity: 40,
        };
      }

      const rowRes = await createRowWithDefaultColumn({
        page: targetPage,
        name: quickRowName.trim() || 'Gallery Row',
        rowType: 'standard',
        height: 360,
        order: rows.filter((r) => r.pageId === targetPageId).length,
        columnCount: 2,
      });

      setPageId(targetPageId);
      setRowId(rowRes.rowId);
      setColumnId(rowRes.columnIds[0] || '');
      setQuickPageName('');
      setQuickRowName('');
      setShowQuickPlace(false);
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Failed to create destination.');
    } finally {
      setCreatingPlace(false);
    }
  };

  const updateItem = (id: string, patch: Partial<QueuedUpload>) => {
    setQueue((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const removeItem = (id: string) => {
    setQueue((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target && target.source === 'file') URL.revokeObjectURL(target.previewUrl);
      return prev.filter((i) => i.id !== id);
    });
  };

  const toggleSpecialRowSelection = (srId: string) => {
    setSelectedSpecialRows((prev) =>
      prev.includes(srId) ? prev.filter((x) => x !== srId) : [...prev, srId],
    );
  };

  const startUploadAll = async () => {
    if (!isVerifiedOwner(auth.currentUser)) {
      setValidationError('Your owner session is not active. Please sign in via Owner Studio first.');
      return;
    }

    const pending = queue.filter((i) => i.status === 'queued' || i.status === 'error');
    if (pending.length === 0) return;

    setUploading(true);
    setValidationError(null);

    try {
      let targetPage = selectedPage || pages[0];
      let targetPageId = targetPage?.id || '';

      if (!targetPage || !targetPageId) {
        targetPageId = await createPage({
          title: 'Home',
          customTitle: 'DOZXX',
          order: 0,
          isVisible: true,
        });
        targetPage = {
          id: targetPageId,
          title: 'Home',
          customTitle: 'DOZXX',
          slug: 'home',
          order: 0,
          isVisible: true,
          backgroundType: 'inherit',
          backgroundValue: '',
          backgroundOverlayOpacity: 40,
        };
        setPageId(targetPageId);
      }

      const existingPageRows = rows.filter((r) => r.pageId === targetPageId);
      let targetRow = existingPageRows.find((r) => r.id === rowId) || existingPageRows[0];
      let targetRowId = targetRow?.id || '';
      let targetColId = '';

      if (!targetRow || !targetRowId) {
        const rowRes = await createRowWithDefaultColumn({
          page: targetPage,
          name: 'Gallery Row',
          rowType: 'standard',
          height: 360,
          order: existingPageRows.length,
          columnCount: 2,
        });
        targetRowId = rowRes.rowId;
        targetColId = rowRes.columnIds[0] || '';
        setRowId(targetRowId);
        setColumnId(targetColId);
      } else {
        const existingRowCols = columns.filter((c) => c.rowId === targetRowId);
        const matchedCol = existingRowCols.find((c) => c.id === columnId) || existingRowCols[0];
        if (matchedCol) {
          targetColId = matchedCol.id;
        } else {
          targetColId = await addColumnToRow(targetRow, existingRowCols);
        }
        setRowId(targetRowId);
        setColumnId(targetColId);
      }

      if (!targetPageId || !targetRowId || !targetColId) {
        throw new Error('Could not resolve destination Page, Row, and Column.');
      }

      for (const item of pending) {
        updateItem(item.id, { status: 'uploading', progress: 10, error: undefined });
        try {
          if (item.source === 'url' && item.remoteUrl) {
            updateItem(item.id, { progress: 65 });
            await createImageRecord({
              title: item.title || 'Untitled Image',
              description: item.description,
              category: item.category || 'work',
              tags: parseCsvTokens(
                item.tagsText,
                SCHEMA_LIMITS.TAGS_MAX_COUNT,
                SCHEMA_LIMITS.TAG_MAX_LEN,
              ),
              keywords: parseCsvTokens(
                item.keywordsText,
                SCHEMA_LIMITS.KEYWORDS_MAX_COUNT,
                SCHEMA_LIMITS.TAG_MAX_LEN,
              ),
              customValues: item.customValues,
              pageId: targetPageId,
              rowId: targetRowId,
              columnId: targetColId,
              specialRowIds: selectedSpecialRows,
              url: item.remoteUrl,
              storagePath: item.remoteUrl.slice(0, 500),
              storageProvider: 'external',
              mimeType: 'image/url',
              sizeBytes: 1,
              uploadDate: item.uploadDate,
              isPublic: targetPage.isVisible,
            });
            updateItem(item.id, { status: 'done', progress: 100 });
          } else if (item.file) {
            const asset = await uploadImageAsset(item.file, (pct) => {
              updateItem(item.id, { progress: pct });
            });

            await createImageRecord({
              title: item.title || 'Untitled Image',
              description: item.description,
              category: item.category || 'work',
              tags: parseCsvTokens(
                item.tagsText,
                SCHEMA_LIMITS.TAGS_MAX_COUNT,
                SCHEMA_LIMITS.TAG_MAX_LEN,
              ),
              keywords: parseCsvTokens(
                item.keywordsText,
                SCHEMA_LIMITS.KEYWORDS_MAX_COUNT,
                SCHEMA_LIMITS.TAG_MAX_LEN,
              ),
              customValues: item.customValues,
              pageId: targetPageId,
              rowId: targetRowId,
              columnId: targetColId,
              specialRowIds: selectedSpecialRows,
              url: asset.url,
              storagePath: asset.storagePath,
              storageProvider: asset.storageProvider,
              mimeType: asset.mimeType,
              sizeBytes: asset.sizeBytes,
              uploadDate: item.uploadDate,
              isPublic: targetPage.isVisible,
            });

            updateItem(item.id, { status: 'done', progress: 100 });
          }
        } catch (err) {
          updateItem(item.id, {
            status: 'error',
            error: err instanceof Error ? err.message : 'Upload failed.',
          });
        }
      }
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Could not prepare destination row.');
    } finally {
      setUploading(false);
    }
  };

  const clearCompleted = () => {
    setQueue((prev) => {
      prev.forEach((item) => {
        if (item.status === 'done' && item.source === 'file') {
          URL.revokeObjectURL(item.previewUrl);
        }
      });
      return prev.filter((item) => item.status !== 'done');
    });
  };

  const pendingCount = queue.filter((q) => q.status === 'queued' || q.status === 'error').length;
  const doneCount = queue.filter((q) => q.status === 'done').length;
  const canStartUpload = pendingCount > 0 && !uploading;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Add Images"
    >
      <div className="w-full max-w-4xl max-h-[90vh] bg-[#121216] border border-zinc-800 flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-zinc-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <ImagePlus className="w-4 h-4 text-zinc-200" />
            <h2 className="text-base font-medium text-white">Add Images</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close uploader"
            className="p-1.5 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Step 1: Destination Placement Selection + Quick Create */}
          <div className="border border-zinc-800 bg-zinc-950/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-medium text-zinc-200">
                1. Destination Page, Row, and Column
              </p>
              <button
                type="button"
                onClick={() => setShowQuickPlace((v) => !v)}
                className="text-xs text-zinc-300 hover:text-white flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{showQuickPlace ? 'Hide Quick Create' : 'Quick Create Page / Row'}</span>
              </button>
            </div>

            {(pages.length === 0 || showQuickPlace) && (
              <form
                onSubmit={(e) => void handleQuickCreatePlacement(e)}
                className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-3 border border-zinc-800 bg-zinc-900/50"
              >
                <input
                  type="text"
                  value={quickPageName}
                  onChange={(e) => setQuickPageName(e.target.value)}
                  placeholder={pages.length === 0 ? 'New page title (required)' : 'New page (or leave blank for current)'}
                  className="h-9 px-3 bg-zinc-950 border border-zinc-800 text-xs text-white"
                />
                <input
                  type="text"
                  value={quickRowName}
                  onChange={(e) => setQuickRowName(e.target.value)}
                  placeholder="New row label (e.g. Featured)"
                  className="h-9 px-3 bg-zinc-950 border border-zinc-800 text-xs text-white"
                />
                <button
                  type="submit"
                  disabled={creatingPlace || (pages.length === 0 && !quickPageName.trim())}
                  className="h-9 px-3 bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 disabled:opacity-40 cursor-pointer"
                >
                  {creatingPlace ? 'Creating…' : 'Create & Select'}
                </button>
              </form>
            )}

            {pages.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select
                  value={pageId}
                  onChange={(e) => {
                    const nextPid = e.target.value;
                    setPageId(nextPid);
                    const firstRow = rows.find((r) => r.pageId === nextPid);
                    setRowId(firstRow?.id || '');
                    const firstCol = columns.find((c) => c.rowId === firstRow?.id);
                    setColumnId(firstCol?.id || '');
                  }}
                  className="h-9 px-3 bg-zinc-900 border border-zinc-800 text-xs text-white"
                >
                  <option value="">Select Page</option>
                  {pages.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>

                <select
                  value={rowId}
                  onChange={(e) => {
                    const nextRid = e.target.value;
                    setRowId(nextRid);
                    const firstCol = columns.find((c) => c.rowId === nextRid);
                    setColumnId(firstCol?.id || '');
                  }}
                  className="h-9 px-3 bg-zinc-900 border border-zinc-800 text-xs text-white"
                >
                  <option value="">
                    {pageRows.length === 0 ? 'Auto-create Gallery Row' : 'Select Row'}
                  </option>
                  {pageRows.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>

                <select
                  value={columnId}
                  onChange={(e) => setColumnId(e.target.value)}
                  className="h-9 px-3 bg-zinc-900 border border-zinc-800 text-xs text-white"
                >
                  <option value="">
                    {rowCols.length === 0 ? 'Auto-create Column 1' : 'Select Column'}
                  </option>
                  {rowCols.map((c, idx) => (
                    <option key={c.id} value={c.id}>
                      Column {idx + 1} ({c.widthPercent}%)
                    </option>
                  ))}
                </select>
              </div>
            )}

            {pages.length > 0 && selectedPage && pageRows.length === 0 && (
              <p className="text-[11px] text-zinc-400">
                "{selectedPage.title}" has no rows yet — uploading will automatically create a
                2-column Gallery Row for your image, or click Quick Create Page / Row above to
                name one first.
              </p>
            )}

            {/* Optional pin to Special Rows on upload */}
            {specialRows.length > 0 && (
              <div className="pt-2 border-t border-zinc-800/80 space-y-1.5">
                <p className="text-[11px] text-zinc-400">
                  Also pin to Special Rows (optional, no file duplication):
                </p>
                <div className="flex flex-wrap gap-2">
                  {specialRows.map((sr) => {
                    const active = selectedSpecialRows.includes(sr.id);
                    const meta = SPECIAL_ROW_LABELS[sr.rowType];
                    return (
                      <button
                        key={sr.id}
                        type="button"
                        onClick={() => toggleSpecialRowSelection(sr.id)}
                        className={`px-2.5 py-1 text-xs border flex items-center gap-1.5 transition-colors cursor-pointer ${
                          active
                            ? 'bg-amber-500/20 border-amber-500/60 text-amber-200'
                            : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {sr.rowType === 'starred' && <Star className="w-3 h-3" />}
                        {sr.rowType === 'downloaded' && <Download className="w-3 h-3" />}
                        {sr.rowType === 'saved' && <Bookmark className="w-3 h-3" />}
                        <span>
                          {meta.symbol} · {sr.name}
                        </span>
                        {active && <Check className="w-3 h-3" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Source Switcher: Upload from Device / Paste vs. Add by Image URL */}
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAddMode('device')}
                className={`px-3.5 py-1.5 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                  addMode === 'device'
                    ? 'bg-white text-zinc-950'
                    : 'border border-zinc-800 text-zinc-400 hover:text-white'
                }`}
              >
                <UploadCloud className="w-3.5 h-3.5" />
                <span>Device Upload / Drop / Paste</span>
              </button>
              <button
                type="button"
                onClick={() => setAddMode('url')}
                className={`px-3.5 py-1.5 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                  addMode === 'url'
                    ? 'bg-white text-zinc-950'
                    : 'border border-zinc-800 text-zinc-400 hover:text-white'
                }`}
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>Add by Image URL</span>
              </button>
            </div>

            {addMode === 'device' ? (
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingOver(true);
                }}
                onDragLeave={() => setIsDraggingOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDraggingOver(false);
                  if (e.dataTransfer.files?.length) {
                    queueFiles(Array.from(e.dataTransfer.files));
                  }
                }}
                className={`block border border-dashed p-8 text-center transition-colors cursor-pointer ${
                  isDraggingOver
                    ? 'border-white bg-zinc-900/90'
                    : 'border-zinc-700 hover:border-zinc-500 bg-zinc-950/50'
                }`}
              >
                <input
                  type="file"
                  multiple
                  accept="image/jpeg,image/jpg,image/png,image/webp,image/gif,image/svg+xml,image/avif,image/bmp"
                  onChange={(e) => {
                    queueFiles(Array.from(e.target.files || []));
                    e.target.value = '';
                  }}
                  className="hidden"
                />
                <UploadCloud className="w-7 h-7 text-zinc-400 mx-auto mb-2" />
                <p className="text-sm text-zinc-200 font-medium">
                  Click, drop images here, or press Ctrl+V to paste from clipboard
                </p>
                <p className="text-xs text-zinc-500 mt-1 flex items-center justify-center gap-1.5">
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  <span>JPG, JPEG, PNG, WEBP, GIF, SVG, AVIF, BMP · Max 25 MB per file</span>
                </p>
              </label>
            ) : (
              <form
                onSubmit={handleAddImageUrl}
                className="border border-zinc-800 bg-zinc-950/60 p-4 space-y-3"
              >
                <p className="text-xs text-zinc-400">
                  Paste a direct https:// image URL to add it with full search tags and metadata.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="url"
                    required
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="https://example.com/photo.jpg"
                    className="sm:col-span-2 h-9 px-3 bg-zinc-900 border border-zinc-800 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={urlTitleInput}
                    onChange={(e) => setUrlTitleInput(e.target.value)}
                    placeholder="Optional image title"
                    className="h-9 px-3 bg-zinc-900 border border-zinc-800 text-xs text-white"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 cursor-pointer"
                >
                  + Add URL to Queue
                </button>
              </form>
            )}
          </div>

          {validationError && (
            <div className="border border-red-900/60 bg-red-950/30 p-3 text-xs text-red-200">
              {validationError}
            </div>
          )}

          {/* Queued Image Previews & Metadata Editors */}
          {queue.length > 0 && (
            <div className="space-y-4">
              {queue.map((item) => (
                <div
                  key={item.id}
                  className="border border-zinc-800 bg-zinc-950/70 p-4 flex flex-col md:flex-row gap-4"
                >
                  <div className="w-full md:w-40 h-32 bg-zinc-900 overflow-hidden shrink-0">
                    <img
                      src={item.previewUrl}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>

                  <div className="flex-1 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono tabular-nums text-zinc-400 truncate">
                        {item.file
                          ? `${item.file.name} · ${formatBytes(item.file.size)}`
                          : `URL · ${item.remoteUrl}`}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {item.status === 'done' && (
                          <span className="text-xs text-emerald-400 flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Added</span>
                          </span>
                        )}
                        {item.status !== 'uploading' && (
                          <button
                            type="button"
                            onClick={() => removeItem(item.id)}
                            aria-label="Remove queued image"
                            className="p-1 text-zinc-400 hover:text-red-300 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <input
                        type="text"
                        value={item.title}
                        disabled={item.status === 'done'}
                        onChange={(e) => updateItem(item.id, { title: e.target.value })}
                        placeholder="Image title (e.g. Luxury House)"
                        className="h-9 px-3 bg-zinc-900 border border-zinc-800 text-xs text-white"
                      />
                      <select
                        value={item.category}
                        disabled={item.status === 'done'}
                        onChange={(e) => updateItem(item.id, { category: e.target.value })}
                        className="h-9 px-3 bg-zinc-900 border border-zinc-800 text-xs text-white capitalize"
                      >
                        {categoryOptions.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                      <input
                        type="date"
                        value={item.uploadDate}
                        disabled={item.status === 'done'}
                        onChange={(e) => updateItem(item.id, { uploadDate: e.target.value })}
                        className="h-9 px-3 bg-zinc-900 border border-zinc-800 text-xs text-white"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        value={item.tagsText}
                        disabled={item.status === 'done'}
                        onChange={(e) => updateItem(item.id, { tagsText: e.target.value })}
                        placeholder="Tags: house, luxury, architecture, pool"
                        className="h-9 px-3 bg-zinc-900 border border-zinc-800 text-xs text-white"
                      />
                      <input
                        type="text"
                        value={item.keywordsText}
                        disabled={item.status === 'done'}
                        onChange={(e) => updateItem(item.id, { keywordsText: e.target.value })}
                        placeholder="Optional keywords (comma separated)"
                        className="h-9 px-3 bg-zinc-900 border border-zinc-800 text-xs text-white"
                      />
                    </div>

                    <textarea
                      rows={2}
                      value={item.description}
                      disabled={item.status === 'done'}
                      onChange={(e) => updateItem(item.id, { description: e.target.value })}
                      placeholder="Image description…"
                      className="w-full p-2.5 bg-zinc-900 border border-zinc-800 text-xs text-white"
                    />

                    {customFields.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {customFields.map((field) => (
                          <input
                            key={field.id}
                            type={field.fieldType === 'number' ? 'number' : 'text'}
                            disabled={item.status === 'done'}
                            value={item.customValues[field.key] ?? ''}
                            onChange={(e) =>
                              updateItem(item.id, {
                                customValues: {
                                  ...item.customValues,
                                  [field.key]: e.target.value,
                                },
                              })
                            }
                            placeholder={field.label}
                            className="h-9 px-3 bg-zinc-900 border border-zinc-800 text-xs text-white"
                          />
                        ))}
                      </div>
                    )}

                    {/* Upload Progress Bar */}
                    {(item.status === 'uploading' || item.status === 'done') && (
                      <div className="space-y-1">
                        <div className="h-1.5 w-full bg-zinc-900 overflow-hidden">
                          <div
                            className="h-full bg-white transition-all duration-150"
                            style={{ width: `${item.progress}%` }}
                          />
                        </div>
                        <p className="text-[11px] font-mono tabular-nums text-zinc-400">
                          {item.progress}%
                        </p>
                      </div>
                    )}

                    {item.error && <p className="text-xs text-red-300">{item.error}</p>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-4 bg-zinc-950">
          <div className="flex items-center gap-3 text-xs text-zinc-400 tabular-nums">
            <span>
              {queue.length} image{queue.length === 1 ? '' : 's'} in queue
            </span>
            {doneCount > 0 && (
              <>
                <span className="text-emerald-400">
                  {doneCount} uploaded
                </span>
                <button
                  type="button"
                  onClick={clearCompleted}
                  className="underline text-zinc-300 hover:text-white cursor-pointer"
                >
                  Clear completed
                </button>
              </>
            )}
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs border border-zinc-800 text-zinc-300 hover:text-white cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              disabled={!canStartUpload}
              onClick={() => void startUploadAll()}
              className="px-5 py-2 text-xs font-medium bg-white text-zinc-950 hover:bg-zinc-200 disabled:opacity-40 cursor-pointer"
            >
              {uploading
                ? 'Uploading…'
                : `Upload ${pendingCount} Image${pendingCount === 1 ? '' : 's'}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
