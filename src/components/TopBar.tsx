import { useState } from 'react';
import { Lock, Menu, Search, X } from 'lucide-react';
import type { GalleryImage, GalleryPage, SiteSettings } from '../types/gallery';
import { SearchBar } from './SearchBar';

interface TopBarProps {
  settings: SiteSettings;
  pages: GalleryPage[];
  activePageId: string | null;
  isOwner: boolean;
  viewMode: 'gallery' | 'dashboard';
  searchQuery: string;
  searchableImages: GalleryImage[];
  onSelectPage: (pageId: string) => void;
  onSearchChange: (q: string) => void;
  onClearSearch: () => void;
  onToggleViewMode: (next: 'gallery' | 'dashboard') => void;
  onOpenOwnerAuth: () => void;
}

export function TopBar({
  settings,
  pages,
  activePageId,
  isOwner,
  viewMode,
  searchQuery,
  searchableImages,
  onSelectPage,
  onSearchChange,
  onClearSearch,
  onToggleViewMode,
  onOpenOwnerAuth,
}: TopBarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);

  const visiblePages = isOwner ? pages : pages.filter((p) => p.isVisible);

  return (
    <header className="sticky top-0 z-30 bg-[#09090B]/90 backdrop-blur-md border-b border-zinc-800/80">
      <div className="max-w-[1440px] mx-auto px-4 md:px-8 h-16 flex items-center justify-between gap-6">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => {
            onClearSearch();
            onToggleViewMode('gallery');
            if (visiblePages[0]) onSelectPage(visiblePages[0].id);
          }}
          className="text-lg font-semibold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          {settings.siteTitle || 'DOZXX'}
        </button>

        {/* Zone 2: Page Navigation Links + Search */}
        <nav
          aria-label="Gallery Pages"
          className="hidden lg:flex items-center gap-6 overflow-x-auto max-w-xl"
        >
          {visiblePages.map((page) => {
            const isActive = viewMode === 'gallery' && activePageId === page.id && !searchQuery;
            return (
              <button
                key={page.id}
                type="button"
                onClick={() => {
                  onClearSearch();
                  onToggleViewMode('gallery');
                  onSelectPage(page.id);
                }}
                className={`text-sm whitespace-nowrap shrink-0 pb-0.5 border-b transition-colors cursor-pointer ${
                  isActive
                    ? 'text-white border-white font-medium'
                    : 'text-zinc-400 border-transparent hover:text-zinc-100'
                }`}
              >
                {page.title}
              </button>
            );
          })}
        </nav>

        {/* Desktop Prominent Search + Zone 3 Action */}
        <div className="flex items-center gap-3 shrink-0 flex-1 lg:flex-initial justify-end">
          {settings.searchEnabled && (
            <div className="hidden md:block w-72 xl:w-80">
              <SearchBar
                query={searchQuery}
                images={searchableImages}
                onQueryChange={onSearchChange}
                onSelectSuggestion={(term) => onSearchChange(term)}
                onClear={onClearSearch}
              />
            </div>
          )}

          {settings.searchEnabled && (
            <button
              type="button"
              onClick={() => setMobileSearchOpen((v) => !v)}
              aria-label="Toggle search"
              className="md:hidden p-2.5 text-zinc-300 hover:text-white border border-zinc-800 cursor-pointer"
            >
              <Search className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              if (isOwner) {
                onToggleViewMode(viewMode === 'dashboard' ? 'gallery' : 'dashboard');
              } else {
                onOpenOwnerAuth();
              }
            }}
            className={`px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
              isOwner
                ? 'bg-white text-zinc-950 hover:bg-zinc-200'
                : 'border border-zinc-700 bg-zinc-950 text-zinc-100 hover:border-zinc-500 hover:text-white'
            }`}
          >
            {!isOwner && <Lock className="w-3.5 h-3.5" />}
            <span>{isOwner && viewMode === 'dashboard' ? 'View Gallery' : 'Owner Studio'}</span>
          </button>

          {visiblePages.length > 0 && (
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle pages menu"
              className="lg:hidden p-2.5 text-zinc-300 hover:text-white border border-zinc-800 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          )}
        </div>
      </div>

      {/* Mobile Search Row */}
      {mobileSearchOpen && settings.searchEnabled && (
        <div className="md:hidden px-4 py-3 border-t border-zinc-900">
          <SearchBar
            autoFocus
            query={searchQuery}
            images={searchableImages}
            onQueryChange={onSearchChange}
            onSelectSuggestion={(term) => onSearchChange(term)}
            onClear={onClearSearch}
          />
        </div>
      )}

      {/* Mobile Pages Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden px-4 py-3 border-t border-zinc-800 bg-[#09090B] flex flex-col gap-1">
          {visiblePages.map((page) => {
            const isActive = viewMode === 'gallery' && activePageId === page.id;
            return (
              <button
                key={page.id}
                type="button"
                onClick={() => {
                  onClearSearch();
                  onToggleViewMode('gallery');
                  onSelectPage(page.id);
                  setMobileMenuOpen(false);
                }}
                className={`text-left px-3 py-2.5 text-sm transition-colors cursor-pointer ${
                  isActive ? 'bg-zinc-900 text-white font-medium' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {page.title}
              </button>
            );
          })}
        </div>
      )}
    </header>
  );
}
