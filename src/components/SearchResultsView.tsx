import { useMemo, useState } from 'react';
import { ArrowDownUp, ImageOff, Search, X } from 'lucide-react';
import { DEFAULT_CATEGORIES, type GalleryImage, type GalleryPage, type TaxonomyItem } from '../types/gallery';

interface SearchResultsViewProps {
  query: string;
  selectedCategory: string;
  selectedTag: string;
  sortOrder: 'newest' | 'oldest';
  images: GalleryImage[];
  pages: GalleryPage[];
  taxonomies: TaxonomyItem[];
  onQueryChange: (q: string) => void;
  onCategoryChange: (cat: string) => void;
  onTagChange: (tag: string) => void;
  onSortChange: (sort: 'newest' | 'oldest') => void;
  onClearAll: () => void;
  onOpenImage: (image: GalleryImage) => void;
}

function SearchResultCard({
  image,
  pageTitle,
  onClick,
}: {
  image: GalleryImage;
  pageTitle?: string;
  onClick: () => void;
}) {
  const [errored, setErrored] = useState(false);

  return (
    <button
      type="button"
      onClick={onClick}
      className="group text-left bg-[#121216] border border-zinc-800/80 hover:border-zinc-600 transition-colors overflow-hidden cursor-pointer"
    >
      <div className="aspect-[4/3] bg-zinc-950 overflow-hidden">
        {errored ? (
          <div className="w-full h-full flex flex-col items-center justify-center p-4 text-xs text-zinc-400">
            <span className="font-medium text-zinc-200 truncate max-w-full">{image.title}</span>
            <span className="text-zinc-500 mt-1">Media unavailable</span>
          </div>
        ) : (
          <img
            src={image.url}
            alt={image.title}
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={() => setErrored(true)}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        )}
      </div>
      <div className="p-3.5 space-y-1.5">
        <p className="text-sm font-medium text-white truncate">{image.title}</p>
        <p className="text-xs text-zinc-400 truncate">
          <span className="capitalize">{image.category}</span>
          {pageTitle && (
            <>
              <span aria-hidden="true"> · </span>
              <span>{pageTitle}</span>
            </>
          )}
          {image.tags.length > 0 && (
            <>
              <span aria-hidden="true"> · </span>
              <span>{image.tags.slice(0, 3).join(', ')}</span>
            </>
          )}
        </p>
      </div>
    </button>
  );
}

export function SearchResultsView({
  query,
  selectedCategory,
  selectedTag,
  sortOrder,
  images,
  pages,
  taxonomies,
  onQueryChange,
  onCategoryChange,
  onTagChange,
  onSortChange,
  onClearAll,
  onOpenImage,
}: SearchResultsViewProps) {
  const pageTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    pages.forEach((p) => map.set(p.id, p.title));
    return map;
  }, [pages]);

  const categories = useMemo(() => {
    const set = new Set<string>(DEFAULT_CATEGORIES);
    taxonomies.filter((t) => t.kind === 'category').forEach((t) => set.add(t.name));
    images.forEach((img) => {
      if (img.category) set.add(img.category);
    });
    return Array.from(set);
  }, [images, taxonomies]);

  const availableTags = useMemo(() => {
    const set = new Set<string>();
    taxonomies.filter((t) => t.kind === 'tag').forEach((t) => set.add(t.name));
    images.forEach((img) => img.tags.forEach((t) => set.add(t)));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [images, taxonomies]);

  const filtered = useMemo(() => {
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const result = images.filter((img) => {
      if (selectedCategory !== 'all' && img.category.toLowerCase() !== selectedCategory.toLowerCase()) {
        return false;
      }
      if (selectedTag !== 'all' && !img.tags.some((t) => t.toLowerCase() === selectedTag.toLowerCase())) {
        return false;
      }
      if (tokens.length === 0) return true;
      const combined = [
        img.title,
        img.description,
        img.category,
        pageTitleMap.get(img.pageId) || '',
        ...img.tags,
        ...img.keywords,
        ...Object.values(img.customValues || {}),
      ]
        .join(' ')
        .toLowerCase();
      return tokens.every((token) => combined.includes(token));
    });

    return result.sort((a, b) => {
      const aParsed = a.createdAt?.toMillis?.() ?? Date.parse(a.uploadDate || '');
      const bParsed = b.createdAt?.toMillis?.() ?? Date.parse(b.uploadDate || '');
      const aTime = Number.isFinite(aParsed) ? aParsed : 0;
      const bTime = Number.isFinite(bParsed) ? bParsed : 0;
      return sortOrder === 'newest' ? bTime - aTime : aTime - bTime;
    });
  }, [images, query, selectedCategory, selectedTag, sortOrder, pageTitleMap]);

  return (
    <section className="relative z-10 max-w-[1440px] mx-auto px-4 md:px-8 py-8 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-zinc-800 pb-5">
        <div>
          <h1 className="text-xl font-medium text-white tracking-tight">
            {query.trim() ? `Results for "${query.trim()}"` : 'Filtered Archive'}
          </h1>
          <p className="text-xs text-zinc-400 mt-1 tabular-nums">
            {filtered.length} {filtered.length === 1 ? 'image' : 'images'} matched across public pages
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-2.5 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder="Refine search…"
              aria-label="Refine search"
              className="w-full h-9 pl-8 pr-3 bg-zinc-950/90 border border-zinc-800 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-zinc-500"
            />
          </div>

          <button
            type="button"
            onClick={() => onSortChange(sortOrder === 'newest' ? 'oldest' : 'newest')}
            className="px-3 py-2 text-xs border border-zinc-800 bg-zinc-950/80 text-zinc-200 hover:border-zinc-600 flex items-center gap-2 transition-colors cursor-pointer"
          >
            <ArrowDownUp className="w-3.5 h-3.5" />
            <span>{sortOrder === 'newest' ? 'Newest First' : 'Oldest First'}</span>
          </button>

          <button
            type="button"
            onClick={onClearAll}
            className="px-3 py-2 text-xs border border-zinc-800 bg-zinc-950/80 text-zinc-300 hover:text-white hover:border-zinc-600 flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>Clear Search</span>
          </button>
        </div>
      </div>

      {/* Category & Tag Interactive Filter Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Category filters">
          <button
            type="button"
            onClick={() => onCategoryChange('all')}
            className={`px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              selectedCategory === 'all'
                ? 'bg-white text-zinc-950'
                : 'bg-zinc-900/70 text-zinc-400 hover:text-white border border-zinc-800'
            }`}
          >
            All Categories
          </button>
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => onCategoryChange(cat)}
              className={`px-3 py-1.5 text-xs font-medium capitalize transition-colors cursor-pointer ${
                selectedCategory.toLowerCase() === cat.toLowerCase()
                  ? 'bg-white text-zinc-950'
                  : 'bg-zinc-900/70 text-zinc-400 hover:text-white border border-zinc-800'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {availableTags.length > 0 && (
          <div className="flex items-center gap-2">
            <label htmlFor="tag-filter" className="text-xs text-zinc-400 whitespace-nowrap">
              Tag
            </label>
            <select
              id="tag-filter"
              value={selectedTag}
              onChange={(e) => onTagChange(e.target.value)}
              className="h-9 px-3 bg-zinc-950 border border-zinc-800 text-xs text-zinc-200 focus:outline-none focus:border-zinc-500"
            >
              <option value="all">All Tags</option>
              {availableTags.map((tag) => (
                <option key={tag} value={tag}>
                  {tag}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="border border-zinc-800/80 bg-[#121216]/95 py-16 px-6 text-center space-y-3">
          <ImageOff className="w-7 h-7 text-zinc-600 mx-auto" />
          <p className="text-sm font-medium text-zinc-200">No matching images found</p>
          <p className="text-xs text-zinc-400 max-w-md mx-auto">
            {images.length === 0
              ? 'No gallery images have been uploaded yet. Upload images in Owner Studio or via Add Image first.'
              : 'Try searching another image name, tag, category, or keyword, or clear active filters.'}
          </p>
          <button
            type="button"
            onClick={onClearAll}
            className="mt-2 px-4 py-2 text-xs font-medium bg-white text-zinc-950 hover:bg-zinc-200 transition-colors cursor-pointer"
          >
            Reset Search & Filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filtered.map((img) => (
            <SearchResultCard
              key={img.id}
              image={img}
              pageTitle={pageTitleMap.get(img.pageId)}
              onClick={() => onOpenImage(img)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
