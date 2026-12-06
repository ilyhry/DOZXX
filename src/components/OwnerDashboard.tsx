import { useEffect, useMemo, useState } from 'react';
import { signOut } from 'firebase/auth';
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  Download,
  Eye,
  EyeOff,
  Globe,
  ImagePlus,
  LayoutGrid,
  LogOut,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Star,
  Tags,
  Trash2,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { uploadImageAsset } from '../lib/storageService';
import { formatBytes, SCHEMA_LIMITS } from '../lib/validation';
import {
  addCustomFieldDef,
  addTaxonomyItem,
  createPage,
  createRowWithDefaultColumn,
  deleteCustomFieldDef,
  deleteImageRecord,
  deletePageAndContents,
  deleteRowAndContents,
  deleteTaxonomyItem,
  reorderPages,
  updatePage,
  updateRow,
  updateSiteSettings,
} from '../services/galleryService';
import {
  DEFAULT_CATEGORIES,
  SPECIAL_ROW_LABELS,
  type BackgroundType,
  type CustomFieldDef,
  type CustomFieldType,
  type GalleryColumn,
  type GalleryImage,
  type GalleryPage,
  type GalleryRow,
  type PageBackgroundType,
  type RowType,
  type SiteSettings,
  type TaxonomyItem,
  type ThemePreset,
} from '../types/gallery';

export type DashboardTabId =
  | 'overview'
  | 'pages'
  | 'images'
  | 'taxonomy'
  | 'settings'
  | 'docs';

export interface DashboardExtensionModule {
  id: string;
  label: string;
  description: string;
  render: () => React.ReactNode;
}

const CUSTOM_DASHBOARD_EXTENSIONS: DashboardExtensionModule[] = [];

export function registerDashboardExtension(mod: DashboardExtensionModule): void {
  if (!CUSTOM_DASHBOARD_EXTENSIONS.some((m) => m.id === mod.id)) {
    CUSTOM_DASHBOARD_EXTENSIONS.push(mod);
  }
}

interface OwnerDashboardProps {
  settings: SiteSettings;
  pages: GalleryPage[];
  rows: GalleryRow[];
  columns: GalleryColumn[];
  images: GalleryImage[];
  taxonomies: TaxonomyItem[];
  customFields: CustomFieldDef[];
  serverVerified: boolean;
  initialTab?: DashboardTabId;
  initialSelectedPageId?: string | null;
  onOpenPageInStudio: (pageId: string) => void;
  onOpenUploader: (preset?: { pageId: string; rowId: string; columnId: string }) => void;
  onOpenImage: (image: GalleryImage) => void;
}

export function OwnerDashboard({
  settings,
  pages,
  rows,
  columns,
  images,
  taxonomies,
  customFields,
  serverVerified,
  initialTab = 'overview',
  initialSelectedPageId,
  onOpenPageInStudio,
  onOpenUploader,
  onOpenImage,
}: OwnerDashboardProps) {
  const [activeTab, setActiveTab] = useState<string>(initialTab);
  const [serverStats, setServerStats] = useState<{
    serverFileCount: number;
    serverTotalBytes: number;
  } | null>(null);

  // Page creation state
  const [newPageTitle, setNewPageTitle] = useState('');
  const [newPageCustomTitle, setNewPageCustomTitle] = useState('');
  const [selectedPageId, setSelectedPageId] = useState<string>(pages[0]?.id || '');

  // Row creation state
  const [newRowName, setNewRowName] = useState('');
  const [newRowType, setNewRowType] = useState<RowType>('standard');
  const [newRowCols, setNewRowCols] = useState(2);
  const [newRowHeight, setNewRowHeight] = useState(340);

  // Image filter inside dashboard
  const [adminImgFilter, setAdminImgFilter] = useState('');

  // Taxonomy & custom fields state
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newTagName, setNewTagName] = useState('');
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [newFieldType, setNewFieldType] = useState<CustomFieldType>('text');

  // Settings local draft
  const [siteTitleDraft, setSiteTitleDraft] = useState(settings.siteTitle);
  const [themeDraft, setThemeDraft] = useState<ThemePreset>(settings.theme);
  const [bgTypeDraft, setBgTypeDraft] = useState<BackgroundType>(settings.backgroundType);
  const [bgValueDraft, setBgValueDraft] = useState(settings.backgroundValue);
  const [bgOverlayDraft, setBgOverlayDraft] = useState(settings.backgroundOverlayOpacity);
  const [bgBlurDraft, setBgBlurDraft] = useState(settings.backgroundBlur);
  const [bgUploadProgress, setBgUploadProgress] = useState<number | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    setSiteTitleDraft(settings.siteTitle);
    setThemeDraft(settings.theme);
    setBgTypeDraft(settings.backgroundType);
    setBgValueDraft(settings.backgroundValue);
    setBgOverlayDraft(settings.backgroundOverlayOpacity);
    setBgBlurDraft(settings.backgroundBlur);
  }, [settings]);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (initialSelectedPageId && pages.some((p) => p.id === initialSelectedPageId)) {
      setSelectedPageId(initialSelectedPageId);
      return;
    }
    if (!selectedPageId && pages[0]) {
      setSelectedPageId(pages[0].id);
    } else if (selectedPageId && !pages.some((p) => p.id === selectedPageId)) {
      setSelectedPageId(pages[0]?.id || '');
    }
  }, [pages, selectedPageId, initialSelectedPageId]);

  useEffect(() => {
    let mounted = true;
    const loadStats = async () => {
      try {
        const token = await auth.currentUser?.getIdToken();
        if (!token) return;
        const res = await fetch('/api/storage/stats', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok && mounted) {
          setServerStats(
            (await res.json()) as { serverFileCount: number; serverTotalBytes: number },
          );
        }
      } catch {
        // optional endpoint stats
      }
    };
    void loadStats();
    return () => {
      mounted = false;
    };
  }, [images.length]);

  const totalImageBytes = useMemo(
    () => images.reduce((acc, img) => acc + (img.sizeBytes || 0), 0),
    [images],
  );

  const selectedPage = pages.find((p) => p.id === selectedPageId) || null;
  const selectedPageRows = useMemo(
    () => rows.filter((r) => r.pageId === selectedPageId).sort((a, b) => a.order - b.order),
    [rows, selectedPageId],
  );

  const filteredAdminImages = useMemo(() => {
    const q = adminImgFilter.trim().toLowerCase();
    if (!q) return images;
    return images.filter((img) =>
      [img.title, img.category, ...img.tags, ...img.keywords].some((v) =>
        v.toLowerCase().includes(q),
      ),
    );
  }, [images, adminImgFilter]);

  const handleTogglePublish = async () => {
    try {
      await updateSiteSettings(settings, { isPublished: !settings.isPublished });
      setFeedback(
        !settings.isPublished
          ? 'Site is now LIVE for visitors.'
          : 'Site unpublished — visitors now see the blank dark canvas.',
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to update publish status.');
    }
  };

  const handleCreatePage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPageTitle.trim()) return;
    try {
      const id = await createPage({
        title: newPageTitle,
        customTitle: newPageCustomTitle || newPageTitle,
        order: pages.length,
        isVisible: true,
      });
      setSelectedPageId(id);
      setNewPageTitle('');
      setNewPageCustomTitle('');
      setFeedback('Page created.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to create page.');
    }
  };

  const handleMovePage = async (idx: number, dir: -1 | 1) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= pages.length) return;
    const copy = [...pages];
    const [moved] = copy.splice(idx, 1);
    copy.splice(targetIdx, 0, moved);
    await reorderPages(copy);
  };

  const handleCreateRow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPage) {
      setFeedback('Select or create a page first.');
      return;
    }
    const defaultLabel =
      newRowType === 'standard'
        ? `Row ${selectedPageRows.length + 1}`
        : SPECIAL_ROW_LABELS[newRowType].label;
    try {
      await createRowWithDefaultColumn({
        page: selectedPage,
        name: newRowName.trim() || defaultLabel,
        rowType: newRowType,
        height: newRowHeight,
        order: selectedPageRows.length,
        columnCount: newRowCols,
      });
      setNewRowName('');
      setFeedback('Row added to page.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to add row.');
    }
  };

  const handleBackgroundFileUpload = async (file: File | null, targetPage?: GalleryPage) => {
    if (!file) return;
    setBgUploadProgress(5);
    try {
      const asset = await uploadImageAsset(file, (pct) => setBgUploadProgress(pct));
      if (targetPage) {
        await updatePage(targetPage, {
          backgroundType: 'image',
          backgroundValue: asset.url,
        });
      } else {
        setBgTypeDraft('image');
        setBgValueDraft(asset.url);
        await updateSiteSettings(settings, {
          backgroundType: 'image',
          backgroundValue: asset.url,
        });
      }
      setFeedback('Background image uploaded and applied.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Background upload failed.');
    } finally {
      setBgUploadProgress(null);
    }
  };

  const handleSaveGlobalSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await updateSiteSettings(settings, {
        siteTitle: siteTitleDraft,
        theme: themeDraft,
        backgroundType: bgTypeDraft,
        backgroundValue: bgValueDraft,
        backgroundOverlayOpacity: bgOverlayDraft,
        backgroundBlur: bgBlurDraft,
      });
      setFeedback('Website settings saved.');
    } finally {
      setSavingSettings(false);
    }
  };

  const coreTabs: Array<{ id: DashboardTabId; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Overview', icon: <LayoutGrid className="w-4 h-4" /> },
    { id: 'pages', label: 'Pages & Rows', icon: <Globe className="w-4 h-4" /> },
    { id: 'images', label: 'Images', icon: <ImagePlus className="w-4 h-4" /> },
    { id: 'taxonomy', label: 'Search & Fields', icon: <Tags className="w-4 h-4" /> },
    { id: 'settings', label: 'Background & Site', icon: <Settings className="w-4 h-4" /> },
    { id: 'docs', label: 'Setup & Security', icon: <ShieldCheck className="w-4 h-4" /> },
  ];

  return (
    <div className="relative z-10 max-w-[1440px] mx-auto px-4 md:px-8 py-8 space-y-8">
      {/* Header Row */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-zinc-800 pb-6">
        <div>
          <h1 className="text-2xl font-medium text-white tracking-tight">DOZXX Owner Dashboard</h1>
          <p className="text-xs text-zinc-400 mt-1">
            Verified administrator: hk1400547@gmail.com
            {serverVerified ? ' · Backend token verified' : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void handleTogglePublish()}
            className={`px-4 py-2 text-xs font-medium border transition-colors flex items-center gap-2 cursor-pointer ${
              settings.isPublished
                ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-200 hover:bg-emerald-500/25'
                : 'bg-white text-zinc-950 border-white hover:bg-zinc-200'
            }`}
          >
            {settings.isPublished ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>{settings.isPublished ? 'Published (Live to Visitors)' : 'Publish Website'}</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenUploader()}
            className="px-4 py-2 text-xs font-medium border border-zinc-700 text-white hover:border-zinc-500 flex items-center gap-2 cursor-pointer"
          >
            <ImagePlus className="w-3.5 h-3.5" />
            <span>Upload Images</span>
          </button>

          <button
            type="button"
            onClick={() => void signOut(auth)}
            className="px-3.5 py-2 text-xs border border-zinc-800 text-zinc-400 hover:text-white flex items-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div className="border border-zinc-700 bg-zinc-900/90 px-4 py-3 text-xs text-zinc-100 flex items-center justify-between">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-zinc-400 hover:text-white cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* KPI Metrics Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <div className="border border-zinc-800 bg-[#121216] p-4">
          <p className="text-xs text-zinc-400">Total Pages</p>
          <p className="text-2xl font-mono tabular-nums text-white mt-1">{pages.length}</p>
        </div>
        <div className="border border-zinc-800 bg-[#121216] p-4">
          <p className="text-xs text-zinc-400">Total Rows</p>
          <p className="text-2xl font-mono tabular-nums text-white mt-1">{rows.length}</p>
        </div>
        <div className="border border-zinc-800 bg-[#121216] p-4">
          <p className="text-xs text-zinc-400">Total Columns</p>
          <p className="text-2xl font-mono tabular-nums text-white mt-1">{columns.length}</p>
        </div>
        <div className="border border-zinc-800 bg-[#121216] p-4">
          <p className="text-xs text-zinc-400">Uploaded Images</p>
          <p className="text-2xl font-mono tabular-nums text-white mt-1">{images.length}</p>
        </div>
        <div className="border border-zinc-800 bg-[#121216] p-4 col-span-2 sm:col-span-1">
          <p className="text-xs text-zinc-400">Storage Used</p>
          <p className="text-2xl font-mono tabular-nums text-white mt-1">
            {formatBytes(Math.max(totalImageBytes, serverStats?.serverTotalBytes || 0))}
          </p>
        </div>
      </div>

      {/* Modular Tab Strip */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-zinc-800 pb-3">
        {coreTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3.5 py-2 text-xs font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === tab.id
                ? 'bg-white text-zinc-950'
                : 'text-zinc-400 hover:text-white border border-zinc-800/80 bg-zinc-950/60'
            }`}
          >
            {tab.icon}
            <span>{tab.label}</span>
          </button>
        ))}

        {CUSTOM_DASHBOARD_EXTENSIONS.map((ext) => (
          <button
            key={ext.id}
            type="button"
            onClick={() => setActiveTab(ext.id)}
            className={`px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === ext.id
                ? 'bg-white text-zinc-950'
                : 'text-zinc-400 hover:text-white border border-zinc-800/80'
            }`}
          >
            {ext.label}
          </button>
        ))}
      </div>

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="border border-zinc-800 bg-[#121216] p-6 space-y-4">
            <h2 className="text-base font-medium text-white">Website Status</h2>
            <p className="text-xs text-zinc-400 leading-relaxed">
              {settings.isPublished
                ? 'Your gallery is published. Visitors can browse visible pages, search images, open the lightbox, and download permitted files.'
                : 'Your site is currently unpublished. Visitors opening DOZXX see a completely blank dark charcoal (#09090B) screen with zero navigation, text, or login prompts.'}
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                onClick={() => setActiveTab('pages')}
                className="px-4 py-2 text-xs font-medium bg-white text-zinc-950 hover:bg-zinc-200 cursor-pointer"
              >
                {pages.length === 0 ? 'Create Your First Page' : 'Manage Pages & Rows'}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('settings')}
                className="px-4 py-2 text-xs border border-zinc-700 text-zinc-200 hover:border-zinc-500 cursor-pointer"
              >
                Customize Background
              </button>
            </div>
          </div>

          <div className="border border-zinc-800 bg-[#121216] p-6 space-y-4">
            <h2 className="text-base font-medium text-white">Recent Uploads</h2>
            {images.length === 0 ? (
              <p className="text-xs text-zinc-500">No images uploaded yet.</p>
            ) : (
              <div className="space-y-2.5">
                {images.slice(0, 5).map((img) => (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => onOpenImage(img)}
                    className="w-full flex items-center justify-between gap-3 p-2 border border-zinc-800/70 hover:border-zinc-600 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={img.url}
                        alt={img.title}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 object-cover bg-zinc-900 shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-white truncate">{img.title}</p>
                        <p className="text-[11px] text-zinc-400 truncate capitalize">
                          {img.category} · {img.storageProvider}
                        </p>
                      </div>
                    </div>
                    <span className="text-[11px] font-mono tabular-nums text-zinc-500 shrink-0">
                      {formatBytes(img.sizeBytes)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: PAGES & ROWS */}
      {activeTab === 'pages' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Pages List & Creator */}
          <div className="lg:col-span-5 border border-zinc-800 bg-[#121216] p-5 space-y-5">
            <h2 className="text-base font-medium text-white">Pages</h2>

            <form onSubmit={(e) => void handleCreatePage(e)} className="space-y-2.5">
              <input
                type="text"
                required
                maxLength={SCHEMA_LIMITS.PAGE_TITLE_MAX}
                value={newPageTitle}
                onChange={(e) => setNewPageTitle(e.target.value)}
                placeholder="New page name (e.g. Architecture)"
                className="w-full h-9 px-3 bg-zinc-950 border border-zinc-800 text-xs text-white"
              />
              <input
                type="text"
                maxLength={SCHEMA_LIMITS.PAGE_CUSTOM_TITLE_MAX}
                value={newPageCustomTitle}
                onChange={(e) => setNewPageCustomTitle(e.target.value)}
                placeholder="Custom display heading (optional)"
                className="w-full h-9 px-3 bg-zinc-950 border border-zinc-800 text-xs text-white"
              />
              <button
                type="submit"
                className="w-full py-2 bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create Page</span>
              </button>
            </form>

            <div className="space-y-2">
              {pages.length === 0 ? (
                <p className="text-xs text-zinc-500 py-4 text-center">
                  No pages yet. Create your first page above.
                </p>
              ) : (
                pages.map((p, idx) => {
                  const selected = p.id === selectedPageId;
                  return (
                    <div
                      key={p.id}
                      className={`border p-3 space-y-2 transition-colors ${
                        selected ? 'border-zinc-500 bg-zinc-900/60' : 'border-zinc-800 bg-zinc-950/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedPageId(p.id)}
                          className="text-left flex-1 min-w-0 cursor-pointer"
                        >
                          <p className="text-sm font-medium text-white truncate">{p.title}</p>
                          <p className="text-[11px] text-zinc-400 truncate">
                            {p.isVisible ? 'Visible to visitors' : 'Hidden draft'} ·{' '}
                            {rows.filter((r) => r.pageId === p.id).length} rows
                          </p>
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleMovePage(idx, -1)}
                            disabled={idx === 0}
                            aria-label="Move page up"
                            className="p-1.5 border border-zinc-800 text-zinc-300 hover:text-white disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleMovePage(idx, 1)}
                            disabled={idx === pages.length - 1}
                            aria-label="Move page down"
                            className="p-1.5 border border-zinc-800 text-zinc-300 hover:text-white disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenPageInStudio(p.id)}
                          className="px-2.5 py-1 text-[11px] bg-white text-zinc-950 font-medium cursor-pointer"
                        >
                          Open Drag Studio
                        </button>
                        <button
                          type="button"
                          onClick={() => void updatePage(p, { isVisible: !p.isVisible })}
                          className="px-2.5 py-1 text-[11px] border border-zinc-800 text-zinc-300 hover:text-white cursor-pointer"
                        >
                          {p.isVisible ? 'Hide' : 'Show'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(`Delete page "${p.title}" and all its rows/images?`)) {
                              void deletePageAndContents(p.id);
                            }
                          }}
                          className="px-2.5 py-1 text-[11px] border border-red-900/50 text-red-300 hover:bg-red-950/40 cursor-pointer"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Selected Page Settings & Rows */}
          <div className="lg:col-span-7 border border-zinc-800 bg-[#121216] p-5 space-y-6">
            {!selectedPage ? (
              <p className="text-xs text-zinc-500">Select or create a page to configure its rows and background.</p>
            ) : (
              <>
                {/* Rename & Page Background Override */}
                <div className="space-y-3 border-b border-zinc-800 pb-5">
                  <h3 className="text-sm font-medium text-white">
                    Page Properties — {selectedPage.title}
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-[11px] text-zinc-400">Page Nav Title</label>
                      <input
                        type="text"
                        defaultValue={selectedPage.title}
                        onBlur={(e) => {
                          if (e.target.value.trim() && e.target.value !== selectedPage.title) {
                            void updatePage(selectedPage, { title: e.target.value });
                          }
                        }}
                        className="w-full h-9 px-3 bg-zinc-950 border border-zinc-800 text-xs text-white"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-zinc-400">Custom Page Heading</label>
                      <input
                        type="text"
                        defaultValue={selectedPage.customTitle}
                        onBlur={(e) => {
                          if (e.target.value !== selectedPage.customTitle) {
                            void updatePage(selectedPage, { customTitle: e.target.value });
                          }
                        }}
                        className="w-full h-9 px-3 bg-zinc-950 border border-zinc-800 text-xs text-white"
                      />
                    </div>
                  </div>

                  {/* Per-page Background Override */}
                  <div className="space-y-3 pt-2 border-t border-zinc-800/70">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <label className="text-[11px] text-zinc-400">Page Background</label>
                        <select
                          value={selectedPage.backgroundType}
                          onChange={(e) =>
                            void updatePage(selectedPage, {
                              backgroundType: e.target.value as PageBackgroundType,
                            })
                          }
                          className="w-full h-9 px-3 bg-zinc-950 border border-zinc-800 text-xs text-white"
                        >
                          <option value="inherit">Inherit Site Background</option>
                          <option value="color">Solid Color</option>
                          <option value="gradient">CSS Gradient</option>
                          <option value="image">Background Image</option>
                        </select>
                      </div>

                      {selectedPage.backgroundType !== 'inherit' && (
                        <div className="space-y-1 sm:col-span-2">
                          <label className="text-[11px] text-zinc-400">
                            {selectedPage.backgroundType === 'image'
                              ? 'Image URL or Upload File'
                              : 'Color Hex or Gradient'}
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              key={selectedPage.id + selectedPage.backgroundValue}
                              defaultValue={selectedPage.backgroundValue}
                              onBlur={(e) =>
                                void updatePage(selectedPage, { backgroundValue: e.target.value })
                              }
                              placeholder={
                                selectedPage.backgroundType === 'color'
                                  ? '#09090B'
                                  : 'https://... or upload image'
                              }
                              className="flex-1 h-9 px-3 bg-zinc-950 border border-zinc-800 text-xs text-white"
                            />
                            {selectedPage.backgroundType === 'image' && (
                              <label className="h-9 px-3 border border-zinc-700 text-xs text-zinc-200 hover:border-zinc-500 flex items-center cursor-pointer whitespace-nowrap">
                                Upload Image
                                <input
                                  type="file"
                                  accept="image/*"
                                  className="hidden"
                                  onChange={(e) =>
                                    void handleBackgroundFileUpload(
                                      e.target.files?.[0] || null,
                                      selectedPage,
                                    )
                                  }
                                />
                              </label>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {selectedPage.backgroundType === 'image' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center bg-zinc-950/60 border border-zinc-800/80 p-3">
                        <div className="space-y-1">
                          <label className="text-[11px] text-zinc-400">
                            Or Pick Existing Gallery Image
                          </label>
                          <select
                            value=""
                            onChange={(e) => {
                              if (e.target.value) {
                                void updatePage(selectedPage, {
                                  backgroundType: 'image',
                                  backgroundValue: e.target.value,
                                });
                              }
                            }}
                            className="w-full h-8 px-2 bg-zinc-900 border border-zinc-800 text-xs text-white"
                          >
                            <option value="">Choose uploaded image…</option>
                            {images.map((img) => (
                              <option key={img.id} value={img.url}>
                                {img.title}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] text-zinc-400 flex justify-between">
                            <span>Page Scrim Darkness</span>
                            <span className="font-mono tabular-nums">
                              {selectedPage.backgroundOverlayOpacity}%
                            </span>
                          </label>
                          <input
                            type="range"
                            min={0}
                            max={95}
                            value={selectedPage.backgroundOverlayOpacity}
                            onChange={(e) =>
                              void updatePage(selectedPage, {
                                backgroundOverlayOpacity: Number(e.target.value),
                              })
                            }
                            className="w-full"
                          />
                        </div>

                        {selectedPage.backgroundValue && (
                          <div className="sm:col-span-2 flex items-center gap-3 pt-1">
                            <img
                              src={selectedPage.backgroundValue}
                              alt="Page background preview"
                              referrerPolicy="no-referrer"
                              className="w-12 h-12 object-cover bg-black border border-zinc-800"
                            />
                            <span className="text-[11px] text-zinc-400 truncate">
                              Active: {selectedPage.backgroundValue}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Add Row Form */}
                <form onSubmit={(e) => void handleCreateRow(e)} className="space-y-3 border-b border-zinc-800 pb-5">
                  <h3 className="text-sm font-medium text-white">Add Row to {selectedPage.title}</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    <input
                      type="text"
                      value={newRowName}
                      onChange={(e) => setNewRowName(e.target.value)}
                      placeholder="Row label"
                      className="h-9 px-3 bg-zinc-950 border border-zinc-800 text-xs text-white"
                    />
                    <select
                      value={newRowType}
                      onChange={(e) => setNewRowType(e.target.value as RowType)}
                      className="h-9 px-3 bg-zinc-950 border border-zinc-800 text-xs text-white"
                    >
                      <option value="standard">Standard Row</option>
                      <option value="starred">☆ · Starred Images</option>
                      <option value="downloaded">⭳ · Downloaded</option>
                      <option value="saved">Save · Saved Images</option>
                    </select>
                    <select
                      value={newRowCols}
                      onChange={(e) => setNewRowCols(Number(e.target.value))}
                      className="h-9 px-3 bg-zinc-950 border border-zinc-800 text-xs text-white"
                    >
                      {[1, 2, 3, 4, 5, 6].map((n) => (
                        <option key={n} value={n}>
                          {n} Column{n === 1 ? '' : 's'}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={SCHEMA_LIMITS.ROW_HEIGHT_MIN}
                      max={SCHEMA_LIMITS.ROW_HEIGHT_MAX}
                      value={newRowHeight}
                      onChange={(e) => setNewRowHeight(Number(e.target.value))}
                      placeholder="Height (px)"
                      className="h-9 px-3 bg-zinc-950 border border-zinc-800 text-xs text-white font-mono tabular-nums"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-4 py-2 bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 cursor-pointer"
                  >
                    + Add Row
                  </button>
                </form>

                {/* Existing Rows */}
                <div className="space-y-2">
                  <h3 className="text-sm font-medium text-white">Rows ({selectedPageRows.length})</h3>
                  {selectedPageRows.map((row) => {
                    const rowCols = columns.filter((c) => c.rowId === row.id);
                    const meta = SPECIAL_ROW_LABELS[row.rowType];
                    return (
                      <div
                        key={row.id}
                        className="border border-zinc-800 bg-zinc-950/60 p-3 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {row.rowType === 'starred' && <Star className="w-3.5 h-3.5 text-amber-400" />}
                          {row.rowType === 'downloaded' && <Download className="w-3.5 h-3.5 text-zinc-300" />}
                          {row.rowType === 'saved' && <Bookmark className="w-3.5 h-3.5 text-zinc-300" />}
                          <span className="text-xs font-medium text-white truncate">
                            {row.rowType !== 'standard' ? `${meta.symbol} · ` : ''}
                            {row.name}
                          </span>
                          <span className="text-[11px] font-mono tabular-nums text-zinc-500">
                            {row.height}px · {rowCols.length} cols
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min={SCHEMA_LIMITS.ROW_HEIGHT_MIN}
                            max={SCHEMA_LIMITS.ROW_HEIGHT_MAX}
                            defaultValue={row.height}
                            onBlur={(e) => {
                              const val = Number(e.target.value);
                              if (val && val !== row.height) void updateRow(row.id, { height: val });
                            }}
                            aria-label="Row height in pixels"
                            className="w-20 h-8 px-2 bg-zinc-900 border border-zinc-800 text-xs text-white font-mono tabular-nums"
                          />
                          <button
                            type="button"
                            onClick={() => onOpenPageInStudio(selectedPage.id)}
                            className="px-2.5 py-1.5 text-[11px] border border-zinc-700 text-zinc-200 hover:border-zinc-500 cursor-pointer"
                          >
                            Edit Columns
                          </button>
                          <button
                            type="button"
                            onClick={() => void deleteRowAndContents(row.id)}
                            className="p-1.5 border border-red-900/50 text-red-300 hover:bg-red-950/40 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: IMAGES */}
      {activeTab === 'images' && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-2.5" />
              <input
                type="search"
                value={adminImgFilter}
                onChange={(e) => setAdminImgFilter(e.target.value)}
                placeholder="Filter uploaded images by title, tag, category…"
                className="w-full h-9 pl-9 pr-3 bg-zinc-950 border border-zinc-800 text-xs text-white"
              />
            </div>
            <button
              type="button"
              onClick={() => onOpenUploader()}
              className="px-4 py-2 text-xs font-medium bg-white text-zinc-950 hover:bg-zinc-200 cursor-pointer"
            >
              + Upload Images
            </button>
          </div>

          {filteredAdminImages.length === 0 ? (
            <div className="border border-zinc-800 bg-[#121216] p-12 text-center text-xs text-zinc-400">
              No images match your filter.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {filteredAdminImages.map((img) => (
                <div
                  key={img.id}
                  className="border border-zinc-800 bg-[#121216] overflow-hidden flex flex-col"
                >
                  <button
                    type="button"
                    onClick={() => onOpenImage(img)}
                    className="aspect-[4/3] bg-zinc-950 overflow-hidden cursor-pointer"
                  >
                    <img
                      src={img.url}
                      alt={img.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </button>
                  <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-white truncate">{img.title}</p>
                      <p className="text-xs text-zinc-400 truncate capitalize">
                        {img.category} · {img.isPublic ? 'Public' : 'Hidden'} ·{' '}
                        {formatBytes(img.sizeBytes)}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-800/80">
                      <button
                        type="button"
                        onClick={() => onOpenImage(img)}
                        className="text-xs text-zinc-200 hover:text-white cursor-pointer"
                      >
                        Edit / Move
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteImageRecord(img)}
                        className="text-xs text-red-300 hover:text-red-200 cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: SEARCH, TAXONOMY & CUSTOM FIELDS */}
      {activeTab === 'taxonomy' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Categories */}
          <div className="border border-zinc-800 bg-[#121216] p-5 space-y-4">
            <h2 className="text-sm font-medium text-white">Categories</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newCategoryName.trim()) return;
                void addTaxonomyItem(newCategoryName, 'category');
                setNewCategoryName('');
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder="Add custom category"
                className="flex-1 h-9 px-3 bg-zinc-950 border border-zinc-800 text-xs text-white"
              />
              <button
                type="submit"
                className="px-3 h-9 bg-white text-zinc-950 text-xs font-medium cursor-pointer"
              >
                Add
              </button>
            </form>
            <div className="space-y-1.5 text-xs">
              {DEFAULT_CATEGORIES.map((c) => (
                <div key={c} className="px-3 py-2 bg-zinc-950/70 border border-zinc-900 text-zinc-300 capitalize">
                  {c} (default)
                </div>
              ))}
              {taxonomies
                .filter((t) => t.kind === 'category')
                .map((t) => (
                  <div
                    key={t.id}
                    className="px-3 py-2 bg-zinc-950 border border-zinc-800 text-white flex items-center justify-between"
                  >
                    <span className="capitalize">{t.name}</span>
                    <button
                      type="button"
                      onClick={() => void deleteTaxonomyItem(t.id)}
                      className="text-red-300 hover:text-red-200 cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                ))}
            </div>
          </div>

          {/* Curated Tags */}
          <div className="border border-zinc-800 bg-[#121216] p-5 space-y-4">
            <h2 className="text-sm font-medium text-white">Searchable Tags</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newTagName.trim()) return;
                void addTaxonomyItem(newTagName, 'tag');
                setNewTagName('');
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={newTagName}
                onChange={(e) => setNewTagName(e.target.value)}
                placeholder="Add curated tag"
                className="flex-1 h-9 px-3 bg-zinc-950 border border-zinc-800 text-xs text-white"
              />
              <button
                type="submit"
                className="px-3 h-9 bg-white text-zinc-950 text-xs font-medium cursor-pointer"
              >
                Add
              </button>
            </form>
            <div className="space-y-1.5 text-xs">
              {taxonomies.filter((t) => t.kind === 'tag').length === 0 ? (
                <p className="text-zinc-500">No preset tags added yet.</p>
              ) : (
                taxonomies
                  .filter((t) => t.kind === 'tag')
                  .map((t) => (
                    <div
                      key={t.id}
                      className="px-3 py-2 bg-zinc-950 border border-zinc-800 text-white flex items-center justify-between"
                    >
                      <span>{t.name}</span>
                      <button
                        type="button"
                        onClick={() => void deleteTaxonomyItem(t.id)}
                        className="text-red-300 hover:text-red-200 cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  ))
              )}
            </div>
          </div>

          {/* Custom Image Fields + Search Toggle */}
          <div className="border border-zinc-800 bg-[#121216] p-5 space-y-4">
            <h2 className="text-sm font-medium text-white">Custom Image Fields & Search</h2>
            <label className="flex items-center justify-between p-3 border border-zinc-800 bg-zinc-950 cursor-pointer">
              <span className="text-xs text-zinc-200">Enable Visitor Search Bar</span>
              <input
                type="checkbox"
                checked={settings.searchEnabled}
                onChange={(e) =>
                  void updateSiteSettings(settings, { searchEnabled: e.target.checked })
                }
              />
            </label>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newFieldLabel.trim()) return;
                void addCustomFieldDef({ label: newFieldLabel, fieldType: newFieldType });
                setNewFieldLabel('');
              }}
              className="space-y-2 pt-2 border-t border-zinc-800"
            >
              <p className="text-xs text-zinc-400">Add Custom Metadata Field</p>
              <input
                type="text"
                value={newFieldLabel}
                onChange={(e) => setNewFieldLabel(e.target.value)}
                placeholder="Field label (e.g. Location, Camera)"
                className="w-full h-9 px-3 bg-zinc-950 border border-zinc-800 text-xs text-white"
              />
              <div className="flex gap-2">
                <select
                  value={newFieldType}
                  onChange={(e) => setNewFieldType(e.target.value as CustomFieldType)}
                  className="flex-1 h-9 px-3 bg-zinc-950 border border-zinc-800 text-xs text-white"
                >
                  <option value="text">Text</option>
                  <option value="number">Number</option>
                  <option value="url">URL</option>
                </select>
                <button
                  type="submit"
                  className="px-4 h-9 bg-white text-zinc-950 text-xs font-medium cursor-pointer"
                >
                  Add Field
                </button>
              </div>
            </form>

            <div className="space-y-1.5 text-xs">
              {customFields.map((f) => (
                <div
                  key={f.id}
                  className="px-3 py-2 bg-zinc-950 border border-zinc-800 text-white flex items-center justify-between"
                >
                  <span>
                    {f.label} <span className="text-zinc-500">({f.fieldType})</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => void deleteCustomFieldDef(f.id)}
                    className="text-red-300 hover:text-red-200 cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: BACKGROUND & SITE SETTINGS */}
      {activeTab === 'settings' && (
        <form
          onSubmit={(e) => void handleSaveGlobalSettings(e)}
          className="max-w-2xl border border-zinc-800 bg-[#121216] p-6 space-y-5"
        >
          <h2 className="text-base font-medium text-white">Website Identity, Background & Permissions</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs text-zinc-400">Website Title</label>
              <input
                type="text"
                value={siteTitleDraft}
                onChange={(e) => setSiteTitleDraft(e.target.value)}
                className="w-full h-9 px-3 bg-zinc-950 border border-zinc-800 text-xs text-white"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs text-zinc-400">Dark Theme Surface</label>
              <select
                value={themeDraft}
                onChange={(e) => setThemeDraft(e.target.value as ThemePreset)}
                className="w-full h-9 px-3 bg-zinc-950 border border-zinc-800 text-xs text-white"
              >
                <option value="charcoal">Charcoal (#09090B)</option>
                <option value="pitch">Pitch Black (#000000)</option>
                <option value="obsidian">Obsidian Slate (#0D0E12)</option>
              </select>
            </div>
          </div>

          <div className="space-y-3 border-t border-zinc-800 pt-4">
            <h3 className="text-sm font-medium text-white">Site-Wide Background</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <select
                value={bgTypeDraft}
                onChange={(e) => setBgTypeDraft(e.target.value as BackgroundType)}
                className="h-9 px-3 bg-zinc-950 border border-zinc-800 text-xs text-white"
              >
                <option value="color">Solid Color</option>
                <option value="gradient">Gradient</option>
                <option value="image">Background Image</option>
              </select>

              <input
                type="text"
                value={bgValueDraft}
                onChange={(e) => setBgValueDraft(e.target.value)}
                placeholder={
                  bgTypeDraft === 'color'
                    ? '#09090B'
                    : bgTypeDraft === 'gradient'
                      ? 'linear-gradient(135deg, #09090B, #18181B)'
                      : 'Image URL or upload below'
                }
                className="sm:col-span-2 h-9 px-3 bg-zinc-950 border border-zinc-800 text-xs text-white"
              />
            </div>

            {bgTypeDraft === 'color' && (
              <div className="flex items-center gap-3">
                <input
                  type="color"
                  value={bgValueDraft.startsWith('#') ? bgValueDraft : '#09090B'}
                  onChange={(e) => setBgValueDraft(e.target.value)}
                  className="w-10 h-9 bg-transparent border border-zinc-800 cursor-pointer"
                />
                <span className="text-xs text-zinc-400">Pick background hex color</span>
              </div>
            )}

            <div className="space-y-2">
              <label className="inline-flex items-center gap-2 px-4 py-2 border border-zinc-700 text-xs text-zinc-200 hover:border-zinc-500 cursor-pointer">
                <ImagePlus className="w-3.5 h-3.5" />
                <span>Upload Any Image as Background</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => void handleBackgroundFileUpload(e.target.files?.[0] || null)}
                />
              </label>
              {bgUploadProgress !== null && (
                <p className="text-xs font-mono tabular-nums text-zinc-400">
                  Uploading background: {bgUploadProgress}%
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div className="space-y-1">
                <label className="text-xs text-zinc-400 flex justify-between">
                  <span>Dark Scrim Overlay</span>
                  <span className="font-mono tabular-nums">{bgOverlayDraft}%</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={95}
                  value={bgOverlayDraft}
                  onChange={(e) => setBgOverlayDraft(Number(e.target.value))}
                  className="w-full"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-zinc-400 flex justify-between">
                  <span>Background Blur</span>
                  <span className="font-mono tabular-nums">{bgBlurDraft}px</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={40}
                  value={bgBlurDraft}
                  onChange={(e) => setBgBlurDraft(Number(e.target.value))}
                  className="w-full"
                />
              </div>
            </div>
          </div>

          <div className="border-t border-zinc-800 pt-4 space-y-3">
            <label className="flex items-center justify-between p-3 border border-zinc-800 bg-zinc-950 cursor-pointer">
              <span className="text-xs text-zinc-200">Allow Visitors to Download Images</span>
              <input
                type="checkbox"
                checked={settings.allowVisitorDownloads}
                onChange={(e) =>
                  void updateSiteSettings(settings, { allowVisitorDownloads: e.target.checked })
                }
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={savingSettings}
            className="px-5 py-2.5 bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 disabled:opacity-50 cursor-pointer"
          >
            {savingSettings ? 'Saving…' : 'Save Settings'}
          </button>
        </form>
      )}

      {/* TAB 6: SETUP, RULES & TESTING GUIDE */}
      {activeTab === 'docs' && (
        <div className="border border-zinc-800 bg-[#121216] p-6 space-y-6 text-xs text-zinc-300 leading-relaxed max-w-4xl">
          <div className="space-y-2">
            <h2 className="text-base font-medium text-white">DOZXX Operations & Security Guide</h2>
            <p className="text-zinc-400">
              Complete configuration reference for owner access, Firestore & Storage rules,
              deployment, and visitor permission testing.
            </p>
          </div>

          <div className="space-y-1.5">
            <h3 className="text-sm font-medium text-white">1. Secret Owner Entry</h3>
            <p>
              Visitors never see a login prompt on the unpublished blank canvas. To open Google
              Sign-In, visit <span className="font-mono text-white">/admin</span> or press{' '}
              <span className="font-mono text-white">Ctrl+Shift+A</span> (
              <span className="font-mono text-white">Cmd+Shift+A</span> on Mac).
            </p>
          </div>

          <div className="space-y-1.5">
            <h3 className="text-sm font-medium text-white">2. Owner vs. Visitor Permissions</h3>
            <p>
              Both <span className="font-mono text-white">firestore.rules</span> and the Express
              backend (<span className="font-mono text-white">verifyIdToken</span>) enforce that
              only the verified Google account{' '}
              <span className="font-mono text-white">hk1400547@gmail.com</span> can create, edit,
              upload, or delete records. Test visitor mode by opening the site in an incognito
              window or signing in with a different Google account.
            </p>
          </div>

          <div className="space-y-1.5">
            <h3 className="text-sm font-medium text-white">3. Storage Rules & Hybrid Uploads</h3>
            <p>
              Uploads automatically use Firebase Cloud Storage when a bucket is active in your
              Firebase project and fall back seamlessly to authenticated Express server storage (
              <span className="font-mono text-white">/api/upload</span>) with magic-byte and SVG
              sanitization checks. Deploy <span className="font-mono text-white">storage.rules</span>{' '}
              when enabling Firebase Cloud Storage in the Firebase Console.
            </p>
          </div>

          <div className="space-y-1.5">
            <h3 className="text-sm font-medium text-white">4. Extending the Owner Dashboard</h3>
            <p>
              Use <span className="font-mono text-white">registerDashboardExtension()</span> in{' '}
              <span className="font-mono text-white">OwnerDashboard.tsx</span> to mount new custom
              owner tools as first-class dashboard tabs.
            </p>
          </div>

          <div className="space-y-1.5 border-t border-zinc-800 pt-4">
            <h3 className="text-sm font-medium text-white">5. Deploying to Vercel (dozxx.vercel.app)</h3>
            <p>
              To host DOZXX for free on{' '}
              <span className="font-mono text-white">dozxx.vercel.app</span>: (1) Export/push this
              project to GitHub (or run <span className="font-mono text-white">vercel --prod</span>{' '}
              with <span className="font-mono text-white">vercel.json</span> included), (2) set
              Project Name / Domain in Vercel → Project → Settings → Domains to{' '}
              <span className="font-mono text-white">dozxx.vercel.app</span>, and (3) add{' '}
              <span className="font-mono text-white">dozxx.vercel.app</span> under Firebase Console
              → Authentication → Settings → Authorized domains so Google Owner Sign-In works.
            </p>
          </div>
        </div>
      )}

      {/* Custom Registered Extension Modules */}
      {CUSTOM_DASHBOARD_EXTENSIONS.map((ext) =>
        activeTab === ext.id ? <div key={ext.id}>{ext.render()}</div> : null,
      )}
    </div>
  );
}
