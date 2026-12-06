import type { Timestamp } from 'firebase/firestore';

export type ThemePreset = 'charcoal' | 'pitch' | 'obsidian';
export type BackgroundType = 'color' | 'gradient' | 'image';
export type PageBackgroundType = 'inherit' | BackgroundType;
export type RowType = 'standard' | 'starred' | 'downloaded' | 'saved';
export type StorageProvider = 'firebase' | 'server' | 'firestore' | 'external';
export type CustomFieldType = 'text' | 'url' | 'number';

export interface SiteSettings {
  id: string;
  siteTitle: string;
  isPublished: boolean;
  theme: ThemePreset;
  backgroundType: BackgroundType;
  backgroundValue: string;
  backgroundOverlayOpacity: number;
  backgroundBlur: number;
  searchEnabled: boolean;
  allowVisitorDownloads: boolean;
  updatedAt?: Timestamp | null;
}

export interface GalleryPage {
  id: string;
  title: string;
  customTitle: string;
  slug: string;
  order: number;
  isVisible: boolean;
  backgroundType: PageBackgroundType;
  backgroundValue: string;
  backgroundOverlayOpacity: number;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface GalleryRow {
  id: string;
  pageId: string;
  name: string;
  rowType: RowType;
  height: number;
  order: number;
  isPublic: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface GalleryColumn {
  id: string;
  pageId: string;
  rowId: string;
  widthPercent: number;
  order: number;
  isPublic: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface GalleryImage {
  id: string;
  title: string;
  description: string;
  category: string;
  tags: string[];
  keywords: string[];
  customValues: Record<string, string>;
  pageId: string;
  rowId: string;
  columnId: string;
  specialRowIds: string[];
  url: string;
  storagePath: string;
  storageProvider: StorageProvider;
  mimeType: string;
  sizeBytes: number;
  uploadDate: string;
  isPublic: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface TaxonomyItem {
  id: string;
  name: string;
  kind: 'category' | 'tag';
  createdAt?: Timestamp | null;
}

export interface CustomFieldDef {
  id: string;
  key: string;
  label: string;
  fieldType: CustomFieldType;
  createdAt?: Timestamp | null;
}

export const DEFAULT_CATEGORIES = ['name', 'place', 'thing', 'work', 'fun'] as const;

export const SPECIAL_ROW_LABELS: Record<RowType, { symbol: string; label: string }> = {
  standard: { symbol: '', label: 'Standard Row' },
  starred: { symbol: '☆', label: 'Starred Images' },
  downloaded: { symbol: '⭳', label: 'Downloaded' },
  saved: { symbol: 'Save', label: 'Saved Images' },
};
