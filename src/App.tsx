import { useEffect, useMemo, useState } from 'react';
import { BackgroundLayer } from './components/BackgroundLayer';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GalleryCanvas } from './components/GalleryCanvas';
import { ImageUploaderModal } from './components/ImageUploaderModal';
import { LightboxModal } from './components/LightboxModal';
import { OwnerAuthModal } from './components/OwnerAuthModal';
import { OwnerDashboard, type DashboardTabId } from './components/OwnerDashboard';
import { SearchResultsView } from './components/SearchResultsView';
import { TopBar } from './components/TopBar';
import { useGalleryStore } from './hooks/useGalleryStore';
import type { GalleryImage } from './types/gallery';

function isAdminLocation(): boolean {
  const path = window.location.pathname.toLowerCase();
  const hash = window.location.hash.toLowerCase();
  return path.startsWith('/admin') || hash === '#admin' || hash.startsWith('#/admin');
}

function DozxxWorkspace() {
  const store = useGalleryStore();

  const [authModalOpen, setAuthModalOpen] = useState(() => isAdminLocation());
  const [viewMode, setViewMode] = useState<'gallery' | 'dashboard'>(() =>
    isAdminLocation() ? 'dashboard' : 'gallery',
  );
  const [dashboardTab, setDashboardTab] = useState<DashboardTabId>('overview');
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [editLayoutMode, setEditLayoutMode] = useState(false);

  // Search & filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedTag, setSelectedTag] = useState('all');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');

  // Lightbox & uploader modals
  const [lightboxImageId, setLightboxImageId] = useState<string | null>(null);
  const [uploaderOpen, setUploaderOpen] = useState(false);
  const [uploaderInitialFiles, setUploaderInitialFiles] = useState<File[] | null>(null);
  const [uploaderPreset, setUploaderPreset] = useState<{
    pageId: string;
    rowId: string;
    columnId: string;
  } | null>(null);

  // Secret keyboard shortcut (Alt+Shift+A or Ctrl/Cmd+Shift+A) & #admin hash listener
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.altKey || e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setAuthModalOpen(true);
      }
    };
    const onHashChange = () => {
      if (isAdminLocation()) {
        setAuthModalOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('hashchange', onHashChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('hashchange', onHashChange);
    };
  }, []);

  // Sync document title
  useEffect(() => {
    if (store.settings.isPublished || store.isOwner) {
      document.title = store.settings.siteTitle || 'DOZXX';
    } else {
      document.title = 'DOZXX';
    }
  }, [store.settings.isPublished, store.settings.siteTitle, store.isOwner]);

  // Select default visible page automatically
  const visiblePages = useMemo(
    () => (store.isOwner ? store.pages : store.pages.filter((p) => p.isVisible)),
    [store.isOwner, store.pages],
  );

  useEffect(() => {
    if (visiblePages.length === 0) {
      setActivePageId(null);
      return;
    }
    if (!activePageId || !visiblePages.some((p) => p.id === activePageId)) {
      setActivePageId(visiblePages[0].id);
    }
  }, [visiblePages, activePageId]);

  const activePage = useMemo(
    () => visiblePages.find((p) => p.id === activePageId) || null,
    [visiblePages, activePageId],
  );

  const searchableImages = useMemo(
    () => (store.isOwner ? store.images : store.images.filter((i) => i.isPublic)),
    [store.isOwner, store.images],
  );

  const lightboxImage: GalleryImage | null = useMemo(
    () => store.images.find((i) => i.id === lightboxImageId) || null,
    [store.images, lightboxImageId],
  );

  const isSearchActive =
    searchQuery.trim().length > 0 || selectedCategory !== 'all' || selectedTag !== 'all';

  const clearSearch = () => {
    setSearchQuery('');
    setSelectedCategory('all');
    setSelectedTag('all');
  };

  // Wait silently on dark charcoal until auth & settings resolve
  if (!store.authReady || !store.settingsLoaded) {
    return <div className="min-h-screen w-full bg-[#09090B]" />;
  }

  // STRICT UNPUBLISHED BLANK VISITOR SCREEN:
  // Zero images, zero navigation, zero text, zero login screen on homepage.
  if (!store.settings.isPublished && !store.isOwner) {
    return (
      <div className="min-h-screen w-full bg-[#09090B]">
        <OwnerAuthModal
          open={authModalOpen}
          user={store.user}
          onClose={() => {
            setAuthModalOpen(false);
            if (window.location.pathname.toLowerCase().startsWith('/admin')) {
              window.history.replaceState({}, '', '/');
            }
          }}
          onOwnerAuthenticated={() => {
            setAuthModalOpen(false);
            setViewMode('dashboard');
          }}
        />
      </div>
    );
  }

  return (
    <div className="relative min-h-screen w-full text-[#FAFAFA]">
      <BackgroundLayer
        settings={store.settings}
        activePage={viewMode === 'gallery' && !isSearchActive ? activePage : null}
      />

      <TopBar
        settings={store.settings}
        pages={store.pages}
        activePageId={activePageId}
        isOwner={store.isOwner}
        viewMode={store.isOwner ? viewMode : 'gallery'}
        searchQuery={searchQuery}
        searchableImages={searchableImages}
        onSelectPage={(pid) => setActivePageId(pid)}
        onSearchChange={(q) => {
          setSearchQuery(q);
          if (q.trim() && viewMode === 'dashboard') {
            setViewMode('gallery');
          }
        }}
        onClearSearch={clearSearch}
        onToggleViewMode={(next) => {
          if (store.isOwner) setViewMode(next);
        }}
        onOpenOwnerAuth={() => setAuthModalOpen(true)}
      />

      {store.isOwner && viewMode === 'dashboard' ? (
        <OwnerDashboard
          settings={store.settings}
          pages={store.pages}
          rows={store.rows}
          columns={store.columns}
          images={store.images}
          taxonomies={store.taxonomies}
          customFields={store.customFields}
          serverVerified={store.serverVerified}
          initialTab={dashboardTab}
          initialSelectedPageId={activePageId}
          onOpenPageInStudio={(pid) => {
            setActivePageId(pid);
            setViewMode('gallery');
            setEditLayoutMode(true);
            clearSearch();
          }}
          onOpenUploader={(preset) => {
            setUploaderPreset(preset || null);
            setUploaderInitialFiles(null);
            setUploaderOpen(true);
          }}
          onOpenImage={(img) => setLightboxImageId(img.id)}
        />
      ) : isSearchActive && store.settings.searchEnabled ? (
        <SearchResultsView
          query={searchQuery}
          selectedCategory={selectedCategory}
          selectedTag={selectedTag}
          sortOrder={sortOrder}
          images={searchableImages}
          pages={visiblePages}
          taxonomies={store.taxonomies}
          onQueryChange={setSearchQuery}
          onCategoryChange={setSelectedCategory}
          onTagChange={setSelectedTag}
          onSortChange={setSortOrder}
          onClearAll={clearSearch}
          onOpenImage={(img) => setLightboxImageId(img.id)}
        />
      ) : activePage ? (
        <GalleryCanvas
          page={activePage}
          rows={store.rows}
          columns={store.columns}
          allImages={searchableImages}
          isOwner={store.isOwner}
          editMode={store.isOwner && editLayoutMode}
          onToggleEditMode={() => setEditLayoutMode((v) => !v)}
          onOpenImage={(img) => setLightboxImageId(img.id)}
          onOpenUploader={(preset, files) => {
            setUploaderPreset(preset);
            setUploaderInitialFiles(files || null);
            setUploaderOpen(true);
          }}
          onOpenDashboardPages={() => {
            setDashboardTab('pages');
            setViewMode('dashboard');
          }}
          onOpenOwnerAuth={() => setAuthModalOpen(true)}
        />
      ) : (
        <main className="relative z-10 max-w-[1440px] mx-auto px-4 md:px-8 py-20 text-center space-y-4">
          {store.isOwner ? (
            <div className="max-w-md mx-auto border border-zinc-800 bg-zinc-950/80 p-8 space-y-4">
              <h1 className="text-lg font-medium text-white">No pages created yet</h1>
              <p className="text-xs text-zinc-400">
                Create your first gallery page, add independent rows and gapless columns, and
                publish when ready for visitors.
              </p>
              <button
                type="button"
                onClick={() => {
                  setDashboardTab('pages');
                  setViewMode('dashboard');
                }}
                className="px-4 py-2 text-xs font-medium bg-white text-zinc-950 hover:bg-zinc-200 cursor-pointer"
              >
                Open Owner Studio
              </button>
            </div>
          ) : (
            <div className="min-h-[60vh]" />
          )}
        </main>
      )}

      <LightboxModal
        image={lightboxImage}
        isOwner={store.isOwner}
        settings={store.settings}
        pages={store.pages}
        rows={store.rows}
        columns={store.columns}
        taxonomies={store.taxonomies}
        customFields={store.customFields}
        onClose={() => setLightboxImageId(null)}
      />

      {store.isOwner && (
        <ImageUploaderModal
          open={uploaderOpen}
          pages={store.pages}
          rows={store.rows}
          columns={store.columns}
          taxonomies={store.taxonomies}
          customFields={store.customFields}
          presetPlacement={uploaderPreset}
          initialFiles={uploaderInitialFiles}
          onClose={() => {
            setUploaderOpen(false);
            setUploaderInitialFiles(null);
          }}
        />
      )}

      <OwnerAuthModal
        open={authModalOpen}
        user={store.user}
        onClose={() => {
          setAuthModalOpen(false);
          if (window.location.pathname.toLowerCase().startsWith('/admin')) {
            window.history.replaceState({}, '', '/');
          }
        }}
        onOwnerAuthenticated={() => {
          setAuthModalOpen(false);
          setViewMode('dashboard');
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <DozxxWorkspace />
    </ErrorBoundary>
  );
}
