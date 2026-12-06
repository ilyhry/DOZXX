import { useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { GalleryImage } from '../types/gallery';

interface SearchBarProps {
  query: string;
  images: GalleryImage[];
  onQueryChange: (next: string) => void;
  onSelectSuggestion: (term: string) => void;
  onClear: () => void;
  autoFocus?: boolean;
  className?: string;
}

interface Suggestion {
  label: string;
  kind: 'Title' | 'Tag' | 'Category' | 'Keyword';
}

export function SearchBar({
  query,
  images,
  onQueryChange,
  onSelectSuggestion,
  onClear,
  autoFocus = false,
  className = '',
}: SearchBarProps) {
  const [focused, setFocused] = useState(false);
  const blurTimeout = useRef<number | null>(null);

  const suggestions = useMemo<Suggestion[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const seen = new Set<string>();
    const out: Suggestion[] = [];

    const push = (label: string, kind: Suggestion['kind']) => {
      const clean = label.trim();
      if (!clean) return;
      const key = `${kind}:${clean.toLowerCase()}`;
      if (!seen.has(key) && clean.toLowerCase().includes(q)) {
        seen.add(key);
        out.push({ label: clean, kind });
      }
    };

    for (const img of images) {
      push(img.title, 'Title');
      push(img.category, 'Category');
      img.tags.forEach((t) => push(t, 'Tag'));
      img.keywords.forEach((k) => push(k, 'Keyword'));
      if (out.length >= 16) break;
    }

    return out.slice(0, 8);
  }, [images, query]);

  return (
    <div className={`relative ${className}`}>
      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-zinc-400 absolute left-3 pointer-events-none" />
        <input
          type="search"
          autoFocus={autoFocus}
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              onClear();
              setFocused(false);
            } else if (e.key === 'Enter') {
              setFocused(false);
            }
          }}
          onFocus={() => {
            if (blurTimeout.current) window.clearTimeout(blurTimeout.current);
            setFocused(true);
          }}
          onBlur={() => {
            blurTimeout.current = window.setTimeout(() => setFocused(false), 150);
          }}
          placeholder="Search names, tags, categories, keywords…"
          aria-label="Search gallery images"
          className="w-full h-10 pl-9 pr-9 bg-zinc-950/80 border border-zinc-800 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-zinc-500 transition-colors"
        />
        {query && (
          <button
            type="button"
            onClick={onClear}
            aria-label="Clear search"
            className="absolute right-2 p-1.5 text-zinc-400 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {focused && suggestions.length > 0 && (
        <div className="absolute left-0 right-0 top-full mt-1 z-40 bg-[#121216] border border-zinc-800 shadow-2xl divide-y divide-zinc-800/70">
          {suggestions.map((item) => (
            <button
              key={`${item.kind}-${item.label}`}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                onSelectSuggestion(item.label);
                setFocused(false);
              }}
              className="w-full px-3.5 py-2.5 flex items-center justify-between text-left hover:bg-zinc-900 transition-colors cursor-pointer"
            >
              <span className="text-sm text-zinc-100 truncate">{item.label}</span>
              <span className="text-xs text-zinc-500 shrink-0 ml-3">{item.kind}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
