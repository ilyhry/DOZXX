import { useEffect, useState } from 'react';
import { Bookmark, Check, Download, Edit3, Star, Trash2, X } from 'lucide-react';
import {
  deleteImageRecord,
  toggleImageSpecialRow,
  updateImageRecord,
} from '../services/galleryService';
import { parseCsvTokens, SCHEMA_LIMITS } from '../lib/validation';
import {
  DEFAULT_CATEGORIES,
  SPECIAL_ROW_LABELS,
  type CustomFieldDef,
  type GalleryColumn,
  type GalleryImage,
  type GalleryPage,
  type GalleryRow,
  type SiteSettings,
  type TaxonomyItem,
} from '../types/gallery';

interface LightboxModalProps {
  image: GalleryImage | null;
  isOwner: boolean;
  settings: SiteSettings;
  pages: GalleryPage[];
  rows: GalleryRow[];
  columns: GalleryColumn[];
  taxonomies: TaxonomyItem[];
  customFields: CustomFieldDef[];
  onClose: () => void;
}

export function LightboxModal({
  image,
  isOwner,
  settings,
  pages,
  rows,
  columns,
  taxonomies,
  customFields,
  onClose,
}: LightboxModalProps) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('work');
  const [tagsText, setTagsText] = useState('');
  const [keywordsText, setKeywordsText] = useState('');
  const [customValues, setCustomValues] = useState<Record<string, string>>({});
  const [targetPageId, setTargetPageId] = useState('');
  const [targetRowId, setTargetRowId] = useState('');
  const [targetColumnId, setTargetColumnId] = useState('');

  useEffect(() => {
    if (!image) return;
    setTitle(image.title);
    setDescription(image.description);
    setCategory(image.category);
    setTagsText(image.tags.join(', '));
    setKeywordsText(image.keywords.join(', '));
    setCustomValues(image.customValues || {});
    setTargetPageId(image.pageId);
    setTargetRowId(image.rowId);
    setTargetColumnId(image.columnId);
    setEditing(false);
    setConfirmDelete(false);
    setStatusMessage(null);
  }, [image]);

  useEffect(() => {
    if (!image) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [image, onClose]);

  if (!image) return null;

  const canDownload = isOwner || settings.allowVisitorDownloads;
  const specialRows = rows.filter((r) => r.rowType !== 'standard');
  const pageRows = rows.filter((r) => r.pageId === targetPageId);
  const rowCols = columns.filter((c) => c.rowId === targetRowId);

  const categoryOptions = Array.from(
    new Set([
      ...DEFAULT_CATEGORIES,
      ...taxonomies.filter((t) => t.kind === 'category').map((t) => t.name),
      category,
    ]),
  );

  const handleDownload = async () => {
    if (!canDownload) return;
    if (image.storageProvider === 'server' && image.url.startsWith('/api/files/')) {
      const filename = image.url.replace('/api/files/', '');
      const a = document.createElement('a');
      a.href = `/api/download/${encodeURIComponent(filename)}?name=${encodeURIComponent(image.title)}`;
      a.download = image.title;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return;
    }

    try {
      const resp = await fetch(image.url);
      const blob = await resp.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = image.title || 'dozxx-image';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(blobUrl);
    } catch {
      const a = document.createElement('a');
      a.href = image.url;
      a.download = image.title || 'dozxx-image';
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
  };

  const handleSaveEdits = async () => {
    if (!isOwner) return;
    const targetPage = pages.find((p) => p.id === targetPageId);
    if (!targetPage || !targetRowId || !targetColumnId) {
      setStatusMessage('Please select a valid destination Page, Row, and Column.');
      return;
    }
    setSaving(true);
    setStatusMessage(null);
    try {
      await updateImageRecord(image, {
        title,
        description,
        category,
        tags: parseCsvTokens(tagsText, SCHEMA_LIMITS.TAGS_MAX_COUNT, SCHEMA_LIMITS.TAG_MAX_LEN),
        keywords: parseCsvTokens(keywordsText, SCHEMA_LIMITS.KEYWORDS_MAX_COUNT, SCHEMA_LIMITS.TAG_MAX_LEN),
        customValues,
        pageId: targetPageId,
        rowId: targetRowId,
        columnId: targetColumnId,
        isPublic: targetPage.isVisible,
      });
      setEditing(false);
      setStatusMessage('Saved changes.');
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Failed to update image.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleSpecialRow = async (specialRowId: string) => {
    if (!isOwner) return;
    setSaving(true);
    setStatusMessage(null);
    try {
      await toggleImageSpecialRow(image, specialRowId);
      setStatusMessage('Updated special row curation.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!isOwner) return;
    setSaving(true);
    try {
      await deleteImageRecord(image);
      onClose();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Failed to delete image.');
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/95 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label={image.title}
    >
      {/* Top-right floating Close button */}
      <button
        type="button"
        onClick={onClose}
        aria-label="Close image viewer"
        className="fixed top-4 right-4 z-50 w-10 h-10 bg-zinc-950/90 border border-zinc-800 text-white hover:bg-zinc-900 flex items-center justify-center transition-colors cursor-pointer"
      >
        <X className="w-5 h-5" />
      </button>

      {/* Main High-Res Image Viewport */}
      <div className="flex-1 min-h-[55vh] lg:min-h-screen flex items-center justify-center p-4 md:p-10 bg-[#050507]">
        <img
          src={image.url}
          alt={image.title}
          referrerPolicy="no-referrer"
          className="max-h-[82vh] lg:max-h-[90vh] max-w-full object-contain select-none"
        />
      </div>

      {/* Metadata & Actions Panel */}
      <aside className="w-full lg:w-[400px] xl:w-[430px] bg-[#0D0D10] border-t lg:border-t-0 lg:border-l border-zinc-800 p-6 lg:overflow-y-auto space-y-6">
        <div className="space-y-2 pr-8">
          <h2 className="text-xl font-medium text-white tracking-tight">{image.title}</h2>
          <p className="text-xs text-zinc-400">
            <span className="capitalize">{image.category}</span>
            <span aria-hidden="true"> · </span>
            <span>{image.uploadDate}</span>
          </p>
        </div>

        {image.description && (
          <p className="text-sm text-zinc-300 leading-relaxed whitespace-pre-wrap">
            {image.description}
          </p>
        )}

        {/* Unboxed Tags & Custom Fields */}
        <div className="space-y-3 border-t border-zinc-800/80 pt-4">
          {image.tags.length > 0 && (
            <div className="space-y-1">
              <p className="text-xs text-zinc-500">Tags</p>
              <p className="text-xs text-zinc-200 leading-relaxed">{image.tags.join(' · ')}</p>
            </div>
          )}

          {customFields.length > 0 && (
            <div className="space-y-2">
              {customFields.map((field) => {
                const val = image.customValues?.[field.key];
                if (!val) return null;
                return (
                  <div key={field.id} className="flex items-baseline justify-between gap-4 text-xs">
                    <span className="text-zinc-500">{field.label}</span>
                    <span className="text-zinc-200 text-right break-all">{val}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Download Button */}
        {canDownload && (
          <button
            type="button"
            onClick={handleDownload}
            className="w-full py-2.5 px-4 bg-white text-zinc-950 text-sm font-medium hover:bg-zinc-200 transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Download Image</span>
          </button>
        )}

        {/* STRICTLY OWNER-ONLY CONTROLS */}
        {isOwner && (
          <div className="border-t border-zinc-800 pt-5 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-300">Owner Controls</span>
              <button
                type="button"
                onClick={() => setEditing((v) => !v)}
                className="px-2.5 py-1.5 text-xs border border-zinc-800 text-zinc-200 hover:border-zinc-600 flex items-center gap-1.5 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>{editing ? 'Cancel Edit' : 'Edit & Move'}</span>
              </button>
            </div>

            {statusMessage && (
              <p className="text-xs text-zinc-300 bg-zinc-900 border border-zinc-800 px-3 py-2">
                {statusMessage}
              </p>
            )}

            {/* Quick Assign to Special Rows (No file duplication) */}
            {specialRows.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs text-zinc-400">Move / Pin to Special Rows (no duplication)</p>
                <div className="flex flex-wrap gap-2">
                  {specialRows.map((sr) => {
                    const active = image.specialRowIds.includes(sr.id);
                    const meta = SPECIAL_ROW_LABELS[sr.rowType];
                    return (
                      <button
                        key={sr.id}
                        type="button"
                        disabled={saving}
                        onClick={() => handleToggleSpecialRow(sr.id)}
                        className={`px-3 py-1.5 text-xs border transition-colors flex items-center gap-1.5 cursor-pointer ${
                          active
                            ? 'bg-amber-500/20 border-amber-500/60 text-amber-200'
                            : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-600'
                        }`}
                      >
                        {sr.rowType === 'starred' && <Star className="w-3.5 h-3.5" />}
                        {sr.rowType === 'downloaded' && <Download className="w-3.5 h-3.5" />}
                        {sr.rowType === 'saved' && <Bookmark className="w-3.5 h-3.5" />}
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

            {editing && (
              <div className="space-y-3 bg-zinc-950/70 border border-zinc-800 p-4">
                <div className="space-y-1">
                  <label className="text-xs text-zinc-400">Title</label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full h-9 px-3 bg-zinc-900 border border-zinc-800 text-xs text-white focus:outline-none focus:border-zinc-600"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs text-zinc-400">Description</label>
                  <textarea
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full p-2.5 bg-zinc-900 border border-zinc-800 text-xs text-white focus:outline-none focus:border-zinc-600"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs text-zinc-400">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full h-9 px-3 bg-zinc-900 border border-zinc-800 text-xs text-white focus:outline-none focus:border-zinc-600"
                  >
                    {categoryOptions.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs text-zinc-400">Tags (comma separated)</label>
                  <input
                    type="text"
                    value={tagsText}
                    onChange={(e) => setTagsText(e.target.value)}
                    className="w-full h-9 px-3 bg-zinc-900 border border-zinc-800 text-xs text-white focus:outline-none focus:border-zinc-600"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs text-zinc-400">Optional Keywords (comma separated)</label>
                  <input
                    type="text"
                    value={keywordsText}
                    onChange={(e) => setKeywordsText(e.target.value)}
                    className="w-full h-9 px-3 bg-zinc-900 border border-zinc-800 text-xs text-white focus:outline-none focus:border-zinc-600"
                  />
                </div>

                {customFields.map((field) => (
                  <div key={field.id} className="space-y-1">
                    <label className="text-xs text-zinc-400">{field.label}</label>
                    <input
                      type={field.fieldType === 'number' ? 'number' : 'text'}
                      value={customValues[field.key] ?? ''}
                      onChange={(e) =>
                        setCustomValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                      }
                      className="w-full h-9 px-3 bg-zinc-900 border border-zinc-800 text-xs text-white focus:outline-none focus:border-zinc-600"
                    />
                  </div>
                ))}

                {/* Move Placement */}
                <div className="pt-2 border-t border-zinc-800 space-y-2">
                  <p className="text-xs font-medium text-zinc-300">Move Placement</p>
                  <select
                    value={targetPageId}
                    onChange={(e) => {
                      const nextPid = e.target.value;
                      setTargetPageId(nextPid);
                      const firstRow = rows.find((r) => r.pageId === nextPid);
                      setTargetRowId(firstRow?.id || '');
                      const firstCol = columns.find((c) => c.rowId === firstRow?.id);
                      setTargetColumnId(firstCol?.id || '');
                    }}
                    className="w-full h-9 px-3 bg-zinc-900 border border-zinc-800 text-xs text-white"
                  >
                    {pages.map((p) => (
                      <option key={p.id} value={p.id}>
                        Page: {p.title}
                      </option>
                    ))}
                  </select>

                  <select
                    value={targetRowId}
                    onChange={(e) => {
                      const nextRid = e.target.value;
                      setTargetRowId(nextRid);
                      const firstCol = columns.find((c) => c.rowId === nextRid);
                      setTargetColumnId(firstCol?.id || '');
                    }}
                    className="w-full h-9 px-3 bg-zinc-900 border border-zinc-800 text-xs text-white"
                  >
                    {pageRows.map((r) => (
                      <option key={r.id} value={r.id}>
                        Row: {r.name}
                      </option>
                    ))}
                  </select>

                  <select
                    value={targetColumnId}
                    onChange={(e) => setTargetColumnId(e.target.value)}
                    className="w-full h-9 px-3 bg-zinc-900 border border-zinc-800 text-xs text-white"
                  >
                    {rowCols.map((c, idx) => (
                      <option key={c.id} value={c.id}>
                        Column {idx + 1} ({c.widthPercent}%)
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveEdits}
                  className="w-full py-2 bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'Saving…' : 'Save Changes'}
                </button>
              </div>
            )}

            {/* Delete Action */}
            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="w-full py-2 px-3 border border-red-900/50 text-red-300 text-xs hover:bg-red-950/30 flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Image</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleDelete}
                  className="flex-1 py-2 bg-red-600 text-white text-xs font-medium hover:bg-red-500 cursor-pointer"
                >
                  Confirm Delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="px-3 py-2 border border-zinc-800 text-xs text-zinc-300 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
