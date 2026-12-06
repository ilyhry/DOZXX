import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  Columns3,
  Download,
  ImagePlus,
  Lock,
  Pencil,
  Plus,
  Star,
  Trash2,
} from 'lucide-react';
import {
  addColumnToRow,
  createRowWithDefaultColumn,
  deleteColumnAndRebalance,
  deleteRowAndContents,
  reorderRows,
  updateColumnWidthsBatch,
  updateRow,
} from '../services/galleryService';
import { clampNumber, SCHEMA_LIMITS, validateImageFile } from '../lib/validation';
import {
  SPECIAL_ROW_LABELS,
  type GalleryColumn,
  type GalleryImage,
  type GalleryPage,
  type GalleryRow,
  type RowType,
} from '../types/gallery';

interface GalleryCanvasProps {
  page: GalleryPage;
  rows: GalleryRow[];
  columns: GalleryColumn[];
  allImages: GalleryImage[];
  isOwner: boolean;
  editMode: boolean;
  onToggleEditMode: () => void;
  onOpenImage: (image: GalleryImage) => void;
  onOpenUploader: (
    preset: { pageId: string; rowId: string; columnId: string },
    initialFiles?: File[],
  ) => void;
  onOpenDashboardPages: () => void;
  onOpenOwnerAuth?: () => void;
}

function ImageCellTile({
  image,
  onClick,
}: {
  image: GalleryImage;
  onClick: () => void;
}) {
  const [errored, setErrored] = useState(false);

  return (
    <button
      type="button"
      onClick={onClick}
      className="group relative w-full h-full min-h-0 overflow-hidden bg-zinc-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white cursor-pointer block"
    >
      {errored ? (
        <div className="w-full h-full flex flex-col items-center justify-center p-4 bg-zinc-900/90 text-zinc-400 text-xs">
          <span className="font-medium text-zinc-200">{image.title}</span>
          <span className="text-zinc-500 mt-1">Media unavailable</span>
        </div>
      ) : (
        <img
          src={image.url}
          alt={image.title}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setErrored(true)}
          className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
        />
      )}
      <div className="hidden sm:flex absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex-col justify-end p-3.5 text-left">
        <span className="text-sm font-medium text-white truncate">{image.title}</span>
        <span className="text-xs text-zinc-300 truncate capitalize">
          {image.category}
          {image.tags.length > 0 ? ` · ${image.tags.slice(0, 3).join(', ')}` : ''}
        </span>
      </div>
    </button>
  );
}

export function GalleryCanvas({
  page,
  rows,
  columns,
  allImages,
  isOwner,
  editMode,
  onToggleEditMode,
  onOpenImage,
  onOpenUploader,
  onOpenDashboardPages,
  onOpenOwnerAuth,
}: GalleryCanvasProps) {
  const pageRows = useMemo(
    () => rows.filter((r) => r.pageId === page.id).sort((a, b) => a.order - b.order),
    [rows, page.id],
  );

  // Local transient widths during active drag (persisted on pointerup)
  const [dragWidths, setDragWidths] = useState<Record<string, number>>({});
  const [dragRowHeights, setDragRowHeights] = useState<Record<string, number>>({});
  const [renamingRowId, setRenamingRowId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [dragOverColId, setDragOverColId] = useState<string | null>(null);
  const [addingQuickRow, setAddingQuickRow] = useState(false);
  const [canvasError, setCanvasError] = useState<string | null>(null);
  const rowContainersRef = useRef<Record<string, HTMLDivElement | null>>({});

  const handleQuickAddRow = async () => {
    setAddingQuickRow(true);
    setCanvasError(null);
    try {
      await createRowWithDefaultColumn({
        page,
        name: `Row ${pageRows.length + 1}`,
        rowType: 'standard',
        height: 360,
        order: pageRows.length,
        columnCount: 2,
      });
    } catch (err) {
      setCanvasError(err instanceof Error ? err.message : 'Failed to add row.');
    } finally {
      setAddingQuickRow(false);
    }
  };

  useEffect(() => {
    setDragWidths({});
    setDragRowHeights({});
  }, [columns, rows]);

  const startColumnResize = (
    e: React.PointerEvent,
    rowId: string,
    leftCol: GalleryColumn,
    rightCol: GalleryColumn,
  ) => {
    e.preventDefault();
    const container = rowContainersRef.current[rowId];
    if (!container) return;
    const containerWidth = container.getBoundingClientRect().width;
    if (containerWidth <= 0) return;

    const startX = e.clientX;
    const startLeft = dragWidths[leftCol.id] ?? leftCol.widthPercent;
    const startRight = dragWidths[rightCol.id] ?? rightCol.widthPercent;
    const combined = startLeft + startRight;

    let latestLeft = startLeft;
    let latestRight = startRight;

    const onMove = (moveEvent: PointerEvent) => {
      const deltaPct = ((moveEvent.clientX - startX) / containerWidth) * 100;
      const nextLeft = clampNumber(
        startLeft + deltaPct,
        SCHEMA_LIMITS.COL_WIDTH_MIN,
        combined - SCHEMA_LIMITS.COL_WIDTH_MIN,
      );
      const nextRight = Number((combined - nextLeft).toFixed(2));
      latestLeft = Number(nextLeft.toFixed(2));
      latestRight = nextRight;

      setDragWidths((prev) => ({
        ...prev,
        [leftCol.id]: latestLeft,
        [rightCol.id]: latestRight,
      }));
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      void updateColumnWidthsBatch([
        { id: leftCol.id, widthPercent: latestLeft },
        { id: rightCol.id, widthPercent: latestRight },
      ]);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startRowHeightResize = (e: React.PointerEvent, row: GalleryRow) => {
    e.preventDefault();
    const startY = e.clientY;
    const startHeight = dragRowHeights[row.id] ?? row.height;
    let latestHeight = startHeight;

    const onMove = (moveEvent: PointerEvent) => {
      latestHeight = Math.round(
        clampNumber(
          startHeight + (moveEvent.clientY - startY),
          SCHEMA_LIMITS.ROW_HEIGHT_MIN,
          SCHEMA_LIMITS.ROW_HEIGHT_MAX,
        ),
      );
      setDragRowHeights((prev) => ({ ...prev, [row.id]: latestHeight }));
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (latestHeight !== row.height) {
        void updateRow(row.id, { height: latestHeight });
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const moveRow = async (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= pageRows.length) return;
    const copy = [...pageRows];
    const [item] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, item);
    await reorderRows(copy);
  };

  const renderSpecialIcon = (rowType: RowType) => {
    if (rowType === 'starred') return <Star className="w-3.5 h-3.5 text-amber-400" />;
    if (rowType === 'downloaded') return <Download className="w-3.5 h-3.5 text-zinc-200" />;
    if (rowType === 'saved') return <Bookmark className="w-3.5 h-3.5 text-zinc-200" />;
    return null;
  };

  return (
    <main className="relative z-10 w-full pb-20">
      {/* Page Title & Owner Inline Studio Toggle */}
      <div className="max-w-[1440px] mx-auto px-4 md:px-8 pt-4 pb-3 sm:pt-8 sm:pb-6 flex flex-col sm:flex-row sm:items-end justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-medium tracking-tight text-white">
            {page.customTitle || page.title}
          </h1>
        </div>

        {isOwner ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const firstRow = pageRows[0];
                const firstCol = firstRow
                  ? columns.find((c) => c.rowId === firstRow.id)
                  : undefined;
                onOpenUploader({
                  pageId: page.id,
                  rowId: firstRow?.id || '',
                  columnId: firstCol?.id || '',
                });
              }}
              className="px-3.5 py-2 text-xs font-medium bg-white text-zinc-950 hover:bg-zinc-200 flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <ImagePlus className="w-3.5 h-3.5" />
              <span>Add Image</span>
            </button>
            <button
              type="button"
              onClick={onToggleEditMode}
              className={`px-3.5 py-2 text-xs font-medium border transition-colors cursor-pointer ${
                editMode
                  ? 'bg-white text-zinc-950 border-white'
                  : 'bg-zinc-950/80 text-zinc-200 border-zinc-800 hover:border-zinc-600'
              }`}
            >
              {editMode ? 'Done Editing Layout' : 'Edit Page Layout'}
            </button>
            <button
              type="button"
              disabled={addingQuickRow}
              onClick={() => void handleQuickAddRow()}
              className="px-3.5 py-2 text-xs font-medium border border-zinc-700 bg-zinc-950/80 text-white hover:border-zinc-500 flex items-center gap-1.5 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{addingQuickRow ? 'Adding Row…' : 'Add Row'}</span>
            </button>
            <button
              type="button"
              onClick={onOpenDashboardPages}
              className="px-3.5 py-2 text-xs border border-zinc-800 bg-zinc-950/80 text-zinc-200 hover:border-zinc-600 transition-colors cursor-pointer"
            >
              Manage Page
            </button>
          </div>
        ) : (
          onOpenOwnerAuth && (
            <button
              type="button"
              onClick={onOpenOwnerAuth}
              className="px-3.5 py-2 text-xs border border-zinc-800 bg-zinc-950/80 text-zinc-300 hover:text-white hover:border-zinc-600 flex items-center gap-1.5 transition-colors cursor-pointer self-start sm:self-auto"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Owner Studio</span>
            </button>
          )
        )}
      </div>

      {canvasError && (
        <div className="max-w-[1440px] mx-auto px-4 md:px-8 pb-4">
          <div className="border border-red-900/60 bg-red-950/40 px-4 py-2.5 text-xs text-red-200">
            {canvasError}
          </div>
        </div>
      )}

      {/* Empty Page State — keep center clear so page background artwork remains unobstructed */}
      {pageRows.length === 0 ? (
        isOwner ? (
          <div className="max-w-[1440px] mx-auto px-4 md:px-8 pt-64 flex justify-center">
            <div className="border border-zinc-800/80 bg-zinc-950/75 backdrop-blur-sm px-6 py-4 flex flex-wrap items-center gap-3">
              <p className="text-xs text-zinc-300">No rows on this page yet.</p>
              <button
                type="button"
                disabled={addingQuickRow}
                onClick={() => void handleQuickAddRow()}
                className="px-4 py-2 text-xs font-medium bg-white text-zinc-950 hover:bg-zinc-200 flex items-center gap-1.5 disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{addingQuickRow ? 'Adding…' : 'Add Row'}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onOpenUploader({
                    pageId: page.id,
                    rowId: '',
                    columnId: '',
                  })
                }
                className="px-4 py-2 text-xs border border-zinc-700 text-zinc-200 hover:border-zinc-500 flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span>Upload Image Here</span>
              </button>
              <button
                type="button"
                onClick={onOpenDashboardPages}
                className="px-4 py-2 text-xs border border-zinc-800 text-zinc-300 hover:border-zinc-600 transition-colors cursor-pointer"
              >
                Manage Rows in Studio
              </button>
            </div>
          </div>
        ) : (
          <div className="min-h-[75vh]" />
        )
      ) : (
        <div className="max-w-[1440px] mx-auto px-0 md:px-8 space-y-0">
          {pageRows.map((row, rowIdx) => {
            const rowCols = columns
              .filter((c) => c.rowId === row.id)
              .sort((a, b) => a.order - b.order);

            const effectiveHeight = dragRowHeights[row.id] ?? row.height;
            const isSpecial = row.rowType !== 'standard';
            const specialMeta = SPECIAL_ROW_LABELS[row.rowType];

            // For special rows, also gather curated images pinned to this special row across the site (without duplicating files!)
            const pinnedCuratedImages = isSpecial
              ? allImages.filter(
                  (img) => img.rowId !== row.id && img.specialRowIds.includes(row.id),
                )
              : [];

            return (
              <section key={row.id} className="w-full relative">
                {/* Row Heading (flush inside special rows or in Owner Edit Mode — zero vertical gap) */}
                {(isSpecial || (isOwner && editMode)) && (
                  <div className="px-4 py-1.5 bg-zinc-950/95 border-x border-t border-zinc-900/80 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      {renderSpecialIcon(row.rowType)}
                      {renamingRowId === row.id ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void updateRow(row.id, { name: renameDraft });
                            setRenamingRowId(null);
                          }}
                          className="flex items-center gap-1.5"
                        >
                          <input
                            type="text"
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            autoFocus
                            className="h-7 px-2 bg-zinc-950 border border-zinc-700 text-xs text-white"
                          />
                          <button
                            type="submit"
                            className="px-2 py-1 text-xs bg-white text-zinc-950 font-medium cursor-pointer"
                          >
                            Save
                          </button>
                        </form>
                      ) : (
                        <span className="text-xs font-medium text-zinc-300">
                          {isSpecial ? `${specialMeta.symbol} · ${row.name}` : row.name}
                        </span>
                      )}
                      {isOwner && editMode && (
                        <span className="text-xs font-mono tabular-nums text-zinc-500">
                          {effectiveHeight}px · {rowCols.length} col{rowCols.length === 1 ? '' : 's'}
                        </span>
                      )}
                    </div>

                    {isOwner && editMode && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingRowId(row.id);
                            setRenameDraft(row.name);
                          }}
                          title="Rename Row"
                          className="p-1.5 border border-zinc-800 text-zinc-300 hover:text-white cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void moveRow(rowIdx, -1)}
                          disabled={rowIdx === 0}
                          title="Move Row Up"
                          className="p-1.5 border border-zinc-800 text-zinc-300 hover:text-white disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void moveRow(rowIdx, 1)}
                          disabled={rowIdx === pageRows.length - 1}
                          title="Move Row Down"
                          className="p-1.5 border border-zinc-800 text-zinc-300 hover:text-white disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void addColumnToRow(row, rowCols)}
                          disabled={rowCols.length >= 6}
                          className="px-2.5 py-1 text-xs border border-zinc-800 text-zinc-200 hover:border-zinc-600 disabled:opacity-40 flex items-center gap-1 cursor-pointer"
                        >
                          <Columns3 className="w-3.5 h-3.5" />
                          <span>+ Column</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteRowAndContents(row.id)}
                          title="Delete Row"
                          className="p-1.5 border border-red-900/50 text-red-300 hover:bg-red-950/40 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* GAPLESS ROW CONTAINER (always 1 horizontal row with columns touching 0px gap even on phone!) */}
                <div
                  ref={(el) => {
                    rowContainersRef.current[row.id] = el;
                  }}
                  className={`relative w-full flex flex-row gap-0 border-x border-zinc-900/80 overflow-hidden bg-zinc-950/60 ${
                    rowIdx === 0 && !isSpecial && !(isOwner && editMode) ? 'border-t' : ''
                  } ${rowIdx === pageRows.length - 1 ? 'border-b' : ''}`}
                >
                  {rowCols.map((col, colIdx) => {
                    const directColImages = allImages.filter((img) => img.columnId === col.id);
                    // Distribute pinned special-row images across columns seamlessly
                    const distributedCurated = isSpecial
                      ? pinnedCuratedImages.filter((_, idx) => idx % rowCols.length === colIdx)
                      : [];
                    const colImages = [...directColImages, ...distributedCurated];
                    const widthPct = dragWidths[col.id] ?? col.widthPercent;
                    const nextCol = rowCols[colIdx + 1];

                    return (
                      <div
                        key={col.id}
                        style={
                          {
                            '--col-w': `${widthPct}%`,
                            '--row-h': `${effectiveHeight}px`,
                          } as React.CSSProperties
                        }
                        onDragOver={(e) => {
                          if (!isOwner) return;
                          e.preventDefault();
                          setDragOverColId(col.id);
                        }}
                        onDragLeave={() => {
                          if (dragOverColId === col.id) setDragOverColId(null);
                        }}
                        onDrop={(e) => {
                          if (!isOwner) return;
                          e.preventDefault();
                          setDragOverColId(null);
                          const files = Array.from(e.dataTransfer.files || []).filter(
                            (f) => validateImageFile(f) === null,
                          );
                          if (files.length > 0) {
                            onOpenUploader(
                              { pageId: page.id, rowId: row.id, columnId: col.id },
                              files,
                            );
                          }
                        }}
                        className={`relative flex-none basis-[var(--col-w)] h-[min(var(--row-h),44vw)] sm:h-[var(--row-h)] min-w-0 flex flex-col overflow-hidden ${
                          dragOverColId === col.id ? 'ring-2 ring-inset ring-white' : ''
                        }`}
                      >
                        {/* Column Media Content */}
                        {colImages.length === 0 ? (
                          <div className="w-full h-full flex flex-col items-center justify-center bg-zinc-950/90 border-r border-zinc-900/60 p-1 sm:p-4 text-center">
                            {isOwner ? (
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenUploader({
                                    pageId: page.id,
                                    rowId: row.id,
                                    columnId: col.id,
                                  })
                                }
                                title={`Upload to Column ${colIdx + 1}`}
                                className="px-1.5 sm:px-3 py-1.5 sm:py-2 border border-dashed border-zinc-700 text-[10px] sm:text-xs text-zinc-300 hover:text-white hover:border-zinc-500 flex items-center justify-center gap-1 sm:gap-1.5 transition-colors cursor-pointer max-w-full"
                              >
                                <Plus className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                                <span className="hidden sm:inline">Upload to Column {colIdx + 1}</span>
                                <span className="sm:hidden">{colIdx + 1}</span>
                              </button>
                            ) : (
                              <span className="text-[10px] sm:text-xs text-zinc-700">·</span>
                            )}
                          </div>
                        ) : colImages.length === 1 ? (
                          <ImageCellTile
                            image={colImages[0]}
                            onClick={() => onOpenImage(colImages[0])}
                          />
                        ) : (
                          <div
                            className="w-full h-full grid gap-0"
                            style={{
                              gridTemplateRows: `repeat(${colImages.length}, minmax(0, 1fr))`,
                            }}
                          >
                            {colImages.map((img) => (
                              <ImageCellTile
                                key={img.id}
                                image={img}
                                onClick={() => onOpenImage(img)}
                              />
                            ))}
                          </div>
                        )}

                        {/* Owner Column Controls Overlay in Edit Mode */}
                        {isOwner && editMode && (
                          <div className="absolute top-1 left-1 sm:top-2 sm:left-2 z-20 flex items-center gap-0.5 sm:gap-1 bg-black/80 backdrop-blur-sm border border-zinc-800 px-1 sm:px-2 py-0.5 sm:py-1">
                            <span className="hidden sm:inline text-[11px] font-mono tabular-nums text-zinc-300">
                              {Math.round(widthPct)}%
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                onOpenUploader({
                                  pageId: page.id,
                                  rowId: row.id,
                                  columnId: col.id,
                                })
                              }
                              title="Upload image into this column"
                              className="p-0.5 sm:p-1 text-zinc-200 hover:text-white cursor-pointer"
                            >
                              <ImagePlus className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                            </button>
                            {rowCols.length > 1 && (
                              <button
                                type="button"
                                onClick={() => void deleteColumnAndRebalance(col, rowCols)}
                                title="Delete Column"
                                className="p-0.5 sm:p-1 text-red-300 hover:text-red-200 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                              </button>
                            )}
                          </div>
                        )}

                        {/* Draggable Vertical Column Divider Handle */}
                        {isOwner && editMode && nextCol && (
                          <div
                            role="separator"
                            aria-orientation="vertical"
                            aria-label="Drag to resize columns"
                            onPointerDown={(e) => startColumnResize(e, row.id, col, nextCol)}
                            className="flex absolute top-0 right-0 bottom-0 w-2.5 sm:w-3 z-30 cursor-col-resize items-center justify-center group/handle select-none touch-none"
                          >
                            <div className="w-[2px] h-full bg-white/40 group-hover/handle:bg-amber-400 transition-colors" />
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {/* Draggable Bottom Row Height Bar in Edit Mode (overlaid flush so rows stay gapless) */}
                  {isOwner && editMode && (
                    <div
                      role="separator"
                      aria-orientation="horizontal"
                      aria-label="Drag to resize row height"
                      onPointerDown={(e) => startRowHeightResize(e, row)}
                      className="absolute left-0 right-0 bottom-0 h-2.5 z-30 cursor-row-resize flex items-center justify-center group/rowh select-none touch-none"
                    >
                      <div className="w-16 h-[2px] bg-white/40 group-hover/rowh:bg-amber-400 transition-colors" />
                    </div>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </main>
  );
}
