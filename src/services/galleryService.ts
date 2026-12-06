import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { deleteStoredAsset } from '../lib/storageService';
import {
  clampNumber,
  generateEntityId,
  isSafeRasterDataUrl,
  sanitizeText,
  SCHEMA_LIMITS,
  slugify,
} from '../lib/validation';

function sanitizeMediaValue(value: string): string {
  const trimmed = value.replace(/\u0000/g, '').trim();
  if (isSafeRasterDataUrl(trimmed)) return trimmed;
  return trimmed.slice(0, SCHEMA_LIMITS.URL_MAX);
}
import type {
  CustomFieldType,
  GalleryColumn,
  GalleryImage,
  GalleryPage,
  GalleryRow,
  PageBackgroundType,
  RowType,
  SiteSettings,
  StorageProvider,
} from '../types/gallery';

const GLOBAL_SETTINGS_PATH = 'siteSettings/global';

export const LIVE_BACKGROUND_ASSET = '/assets/aistudio/926123110891049096_1cb5a754.jpg';

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  id: 'global',
  siteTitle: 'DOZXX',
  isPublished: true,
  theme: 'pitch',
  backgroundType: 'color',
  backgroundValue: '#000000',
  backgroundOverlayOpacity: 15,
  backgroundBlur: 0,
  searchEnabled: true,
  allowVisitorDownloads: true,
};

export const INITIAL_LIVE_PAGE: GalleryPage = {
  id: 'page_main',
  title: 'Home',
  customTitle: 'DOZXX',
  slug: 'home',
  order: 0,
  isVisible: true,
  backgroundType: 'image',
  backgroundValue: LIVE_BACKGROUND_ASSET,
  backgroundOverlayOpacity: 15,
};

export async function ensureSiteSettingsInitialized(): Promise<SiteSettings> {
  const ref = doc(db, 'siteSettings', 'global');
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return { id: snap.id, ...(snap.data() as Omit<SiteSettings, 'id'>) };
    }
    const batch = writeBatch(db);
    batch.set(ref, {
      siteTitle: DEFAULT_SITE_SETTINGS.siteTitle,
      isPublished: DEFAULT_SITE_SETTINGS.isPublished,
      theme: DEFAULT_SITE_SETTINGS.theme,
      backgroundType: DEFAULT_SITE_SETTINGS.backgroundType,
      backgroundValue: DEFAULT_SITE_SETTINGS.backgroundValue,
      backgroundOverlayOpacity: DEFAULT_SITE_SETTINGS.backgroundOverlayOpacity,
      backgroundBlur: DEFAULT_SITE_SETTINGS.backgroundBlur,
      searchEnabled: DEFAULT_SITE_SETTINGS.searchEnabled,
      allowVisitorDownloads: DEFAULT_SITE_SETTINGS.allowVisitorDownloads,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'pages', INITIAL_LIVE_PAGE.id), {
      title: INITIAL_LIVE_PAGE.title,
      customTitle: INITIAL_LIVE_PAGE.customTitle,
      slug: INITIAL_LIVE_PAGE.slug,
      order: INITIAL_LIVE_PAGE.order,
      isVisible: INITIAL_LIVE_PAGE.isVisible,
      backgroundType: INITIAL_LIVE_PAGE.backgroundType,
      backgroundValue: INITIAL_LIVE_PAGE.backgroundValue,
      backgroundOverlayOpacity: INITIAL_LIVE_PAGE.backgroundOverlayOpacity,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return DEFAULT_SITE_SETTINGS;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, GLOBAL_SETTINGS_PATH);
  }
}

export async function updateSiteSettings(
  current: SiteSettings,
  patch: Partial<Omit<SiteSettings, 'id' | 'updatedAt'>>,
): Promise<void> {
  const ref = doc(db, 'siteSettings', 'global');
  const next = {
    siteTitle: sanitizeText(patch.siteTitle ?? current.siteTitle, SCHEMA_LIMITS.SITE_TITLE_MAX) || 'DOZXX',
    isPublished: patch.isPublished ?? current.isPublished,
    theme: patch.theme ?? current.theme,
    backgroundType: patch.backgroundType ?? current.backgroundType,
    backgroundValue: sanitizeMediaValue(patch.backgroundValue ?? current.backgroundValue),
    backgroundOverlayOpacity: clampNumber(
      patch.backgroundOverlayOpacity ?? current.backgroundOverlayOpacity,
      0,
      95,
    ),
    backgroundBlur: clampNumber(patch.backgroundBlur ?? current.backgroundBlur, 0, 40),
    searchEnabled: patch.searchEnabled ?? current.searchEnabled,
    allowVisitorDownloads: patch.allowVisitorDownloads ?? current.allowVisitorDownloads,
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(ref, next);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, GLOBAL_SETTINGS_PATH);
  }
}

export async function createPage(input: {
  title: string;
  customTitle?: string;
  order: number;
  isVisible?: boolean;
}): Promise<string> {
  const pageId = generateEntityId('page');
  const title = sanitizeText(input.title, SCHEMA_LIMITS.PAGE_TITLE_MAX) || 'Untitled Page';
  const customTitle = sanitizeText(input.customTitle ?? title, SCHEMA_LIMITS.PAGE_CUSTOM_TITLE_MAX);
  const slug = slugify(title);
  const isVisible = input.isVisible ?? true;

  try {
    await setDoc(doc(db, 'pages', pageId), {
      title,
      customTitle,
      slug,
      order: clampNumber(input.order, 0, 100000),
      isVisible,
      backgroundType: 'inherit',
      backgroundValue: '',
      backgroundOverlayOpacity: 40,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return pageId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `pages/${pageId}`);
  }
}

export async function updatePage(
  page: GalleryPage,
  patch: Partial<{
    title: string;
    customTitle: string;
    order: number;
    isVisible: boolean;
    backgroundType: PageBackgroundType;
    backgroundValue: string;
    backgroundOverlayOpacity: number;
  }>,
): Promise<void> {
  const nextTitle = sanitizeText(patch.title ?? page.title, SCHEMA_LIMITS.PAGE_TITLE_MAX) || page.title;
  const nextVisible = patch.isVisible ?? page.isVisible;
  const visibilityChanged = patch.isVisible !== undefined && patch.isVisible !== page.isVisible;

  try {
    if (visibilityChanged) {
      // Atomically sync isPublic across child rows, columns, and images
      const batch = writeBatch(db);
      batch.update(doc(db, 'pages', page.id), {
        title: nextTitle,
        customTitle: sanitizeText(patch.customTitle ?? page.customTitle, SCHEMA_LIMITS.PAGE_CUSTOM_TITLE_MAX),
        slug: slugify(nextTitle),
        order: clampNumber(patch.order ?? page.order, 0, 100000),
        isVisible: nextVisible,
        backgroundType: patch.backgroundType ?? page.backgroundType,
        backgroundValue: sanitizeMediaValue(patch.backgroundValue ?? page.backgroundValue),
        backgroundOverlayOpacity: clampNumber(
          patch.backgroundOverlayOpacity ?? page.backgroundOverlayOpacity,
          0,
          95,
        ),
        updatedAt: serverTimestamp(),
      });

      const [rowsSnap, colsSnap, imgsSnap] = await Promise.all([
        getDocs(query(collection(db, 'rows'), where('pageId', '==', page.id))),
        getDocs(query(collection(db, 'columns'), where('pageId', '==', page.id))),
        getDocs(query(collection(db, 'images'), where('pageId', '==', page.id))),
      ]);

      rowsSnap.docs.forEach((d) => batch.update(d.ref, { isPublic: nextVisible, updatedAt: serverTimestamp() }));
      colsSnap.docs.forEach((d) => batch.update(d.ref, { isPublic: nextVisible, updatedAt: serverTimestamp() }));
      imgsSnap.docs.forEach((d) => batch.update(d.ref, { isPublic: nextVisible, updatedAt: serverTimestamp() }));
      await batch.commit();
    } else {
      await updateDoc(doc(db, 'pages', page.id), {
        title: nextTitle,
        customTitle: sanitizeText(patch.customTitle ?? page.customTitle, SCHEMA_LIMITS.PAGE_CUSTOM_TITLE_MAX),
        slug: slugify(nextTitle),
        order: clampNumber(patch.order ?? page.order, 0, 100000),
        isVisible: nextVisible,
        backgroundType: patch.backgroundType ?? page.backgroundType,
        backgroundValue: sanitizeMediaValue(patch.backgroundValue ?? page.backgroundValue),
        backgroundOverlayOpacity: clampNumber(
          patch.backgroundOverlayOpacity ?? page.backgroundOverlayOpacity,
          0,
          95,
        ),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `pages/${page.id}`);
  }
}

export async function reorderPages(orderedPages: GalleryPage[]): Promise<void> {
  try {
    const batch = writeBatch(db);
    orderedPages.forEach((p, idx) => {
      batch.update(doc(db, 'pages', p.id), {
        order: idx,
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'pages');
  }
}

export async function deletePageAndContents(pageId: string): Promise<void> {
  try {
    const [rowsSnap, colsSnap, imgsSnap] = await Promise.all([
      getDocs(query(collection(db, 'rows'), where('pageId', '==', pageId))),
      getDocs(query(collection(db, 'columns'), where('pageId', '==', pageId))),
      getDocs(query(collection(db, 'images'), where('pageId', '==', pageId))),
    ]);

    for (const imgDoc of imgsSnap.docs) {
      const data = imgDoc.data() as { storagePath?: string; storageProvider?: StorageProvider };
      if (data.storagePath && data.storageProvider) {
        await deleteStoredAsset(data.storagePath, data.storageProvider);
      }
    }

    const batch = writeBatch(db);
    imgsSnap.docs.forEach((d) => batch.delete(d.ref));
    colsSnap.docs.forEach((d) => batch.delete(d.ref));
    rowsSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'pages', pageId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `pages/${pageId}`);
  }
}

export async function createRowWithDefaultColumn(input: {
  page: GalleryPage;
  name: string;
  rowType: RowType;
  height: number;
  order: number;
  columnCount?: number;
}): Promise<{ rowId: string; columnIds: string[] }> {
  const rowId = generateEntityId('row');
  const colCount = clampNumber(input.columnCount ?? 1, 1, 6);
  const equalWidth = Number((100 / colCount).toFixed(2));
  const columnIds: string[] = [];

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'rows', rowId), {
      pageId: input.page.id,
      name: sanitizeText(input.name, SCHEMA_LIMITS.ROW_NAME_MAX) || 'Row',
      rowType: input.rowType,
      height: clampNumber(input.height, SCHEMA_LIMITS.ROW_HEIGHT_MIN, SCHEMA_LIMITS.ROW_HEIGHT_MAX),
      order: clampNumber(input.order, 0, 100000),
      isPublic: input.page.isVisible,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    for (let i = 0; i < colCount; i += 1) {
      const colId = generateEntityId('col');
      columnIds.push(colId);
      const width = i === colCount - 1 ? Number((100 - equalWidth * (colCount - 1)).toFixed(2)) : equalWidth;
      batch.set(doc(db, 'columns', colId), {
        pageId: input.page.id,
        rowId,
        widthPercent: clampNumber(width, SCHEMA_LIMITS.COL_WIDTH_MIN, SCHEMA_LIMITS.COL_WIDTH_MAX),
        order: i,
        isPublic: input.page.isVisible,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return { rowId, columnIds };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `rows/${rowId}`);
  }
}

export async function updateRow(
  rowId: string,
  patch: Partial<{ name: string; height: number; order: number }>,
): Promise<void> {
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.name !== undefined) {
    payload.name = sanitizeText(patch.name, SCHEMA_LIMITS.ROW_NAME_MAX) || 'Row';
  }
  if (patch.height !== undefined) {
    payload.height = clampNumber(patch.height, SCHEMA_LIMITS.ROW_HEIGHT_MIN, SCHEMA_LIMITS.ROW_HEIGHT_MAX);
  }
  if (patch.order !== undefined) {
    payload.order = clampNumber(patch.order, 0, 100000);
  }
  try {
    await updateDoc(doc(db, 'rows', rowId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rows/${rowId}`);
  }
}

export async function reorderRows(orderedRows: GalleryRow[]): Promise<void> {
  try {
    const batch = writeBatch(db);
    orderedRows.forEach((r, idx) => {
      batch.update(doc(db, 'rows', r.id), {
        order: idx,
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'rows');
  }
}

export async function deleteRowAndContents(rowId: string): Promise<void> {
  try {
    const [colsSnap, imgsSnap] = await Promise.all([
      getDocs(query(collection(db, 'columns'), where('rowId', '==', rowId))),
      getDocs(query(collection(db, 'images'), where('rowId', '==', rowId))),
    ]);

    for (const imgDoc of imgsSnap.docs) {
      const data = imgDoc.data() as { storagePath?: string; storageProvider?: StorageProvider };
      if (data.storagePath && data.storageProvider) {
        await deleteStoredAsset(data.storagePath, data.storageProvider);
      }
    }

    const batch = writeBatch(db);
    imgsSnap.docs.forEach((d) => batch.delete(d.ref));
    colsSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'rows', rowId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `rows/${rowId}`);
  }
}

export async function addColumnToRow(
  row: GalleryRow,
  existingCols: GalleryColumn[],
): Promise<string> {
  const newColId = generateEntityId('col');
  const nextCount = existingCols.length + 1;
  const equalWidth = Number((100 / nextCount).toFixed(2));

  try {
    const batch = writeBatch(db);
    existingCols.forEach((c, idx) => {
      batch.update(doc(db, 'columns', c.id), {
        widthPercent: clampNumber(equalWidth, SCHEMA_LIMITS.COL_WIDTH_MIN, SCHEMA_LIMITS.COL_WIDTH_MAX),
        order: idx,
        updatedAt: serverTimestamp(),
      });
    });

    const lastWidth = Number((100 - equalWidth * existingCols.length).toFixed(2));
    batch.set(doc(db, 'columns', newColId), {
      pageId: row.pageId,
      rowId: row.id,
      widthPercent: clampNumber(lastWidth, SCHEMA_LIMITS.COL_WIDTH_MIN, SCHEMA_LIMITS.COL_WIDTH_MAX),
      order: existingCols.length,
      isPublic: row.isPublic,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return newColId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `columns/${newColId}`);
  }
}

export async function updateColumnWidthsBatch(
  updates: Array<{ id: string; widthPercent: number }>,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    for (const item of updates) {
      batch.update(doc(db, 'columns', item.id), {
        widthPercent: clampNumber(
          Number(item.widthPercent.toFixed(2)),
          SCHEMA_LIMITS.COL_WIDTH_MIN,
          SCHEMA_LIMITS.COL_WIDTH_MAX,
        ),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'columns');
  }
}

export async function deleteColumnAndRebalance(
  column: GalleryColumn,
  siblingCols: GalleryColumn[],
): Promise<void> {
  const remaining = siblingCols.filter((c) => c.id !== column.id);
  try {
    const imgsSnap = await getDocs(query(collection(db, 'images'), where('columnId', '==', column.id)));
    for (const imgDoc of imgsSnap.docs) {
      const data = imgDoc.data() as { storagePath?: string; storageProvider?: StorageProvider };
      if (data.storagePath && data.storageProvider) {
        await deleteStoredAsset(data.storagePath, data.storageProvider);
      }
    }

    const batch = writeBatch(db);
    imgsSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'columns', column.id));

    if (remaining.length > 0) {
      const equalWidth = Number((100 / remaining.length).toFixed(2));
      remaining.forEach((c, idx) => {
        const w = idx === remaining.length - 1 ? Number((100 - equalWidth * idx).toFixed(2)) : equalWidth;
        batch.update(doc(db, 'columns', c.id), {
          widthPercent: clampNumber(w, SCHEMA_LIMITS.COL_WIDTH_MIN, SCHEMA_LIMITS.COL_WIDTH_MAX),
          order: idx,
          updatedAt: serverTimestamp(),
        });
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `columns/${column.id}`);
  }
}

export async function createImageRecord(input: {
  title: string;
  description: string;
  category: string;
  tags: string[];
  keywords: string[];
  customValues: Record<string, string>;
  pageId: string;
  rowId: string;
  columnId: string;
  specialRowIds?: string[];
  url: string;
  storagePath: string;
  storageProvider: StorageProvider;
  mimeType: string;
  sizeBytes: number;
  uploadDate: string;
  isPublic: boolean;
}): Promise<string> {
  const imageId = generateEntityId('img');
  try {
    await setDoc(doc(db, 'images', imageId), {
      title: sanitizeText(input.title, SCHEMA_LIMITS.IMAGE_TITLE_MAX) || 'Untitled Image',
      description: sanitizeText(input.description, SCHEMA_LIMITS.IMAGE_DESC_MAX),
      category: sanitizeText(input.category, SCHEMA_LIMITS.CATEGORY_MAX) || 'work',
      tags: input.tags.slice(0, SCHEMA_LIMITS.TAGS_MAX_COUNT).map((t) => sanitizeText(t, SCHEMA_LIMITS.TAG_MAX_LEN)).filter(Boolean),
      keywords: input.keywords.slice(0, SCHEMA_LIMITS.KEYWORDS_MAX_COUNT).map((k) => sanitizeText(k, SCHEMA_LIMITS.TAG_MAX_LEN)).filter(Boolean),
      customValues: input.customValues,
      pageId: input.pageId,
      rowId: input.rowId,
      columnId: input.columnId,
      specialRowIds: (input.specialRowIds ?? []).slice(0, SCHEMA_LIMITS.SPECIAL_ROWS_MAX_COUNT),
      url: sanitizeMediaValue(input.url),
      storagePath: sanitizeText(input.storagePath, 500),
      storageProvider: input.storageProvider,
      mimeType: sanitizeText(input.mimeType, 80) || 'image/jpeg',
      sizeBytes: clampNumber(input.sizeBytes, 1, SCHEMA_LIMITS.MAX_FILE_SIZE_BYTES),
      uploadDate: sanitizeText(input.uploadDate, 40),
      isPublic: input.isPublic,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return imageId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `images/${imageId}`);
  }
}

export async function updateImageRecord(
  image: GalleryImage,
  patch: Partial<{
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
    isPublic: boolean;
  }>,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'images', image.id), {
      title: sanitizeText(patch.title ?? image.title, SCHEMA_LIMITS.IMAGE_TITLE_MAX) || image.title,
      description: sanitizeText(patch.description ?? image.description, SCHEMA_LIMITS.IMAGE_DESC_MAX),
      category: sanitizeText(patch.category ?? image.category, SCHEMA_LIMITS.CATEGORY_MAX) || image.category,
      tags: (patch.tags ?? image.tags)
        .slice(0, SCHEMA_LIMITS.TAGS_MAX_COUNT)
        .map((t) => sanitizeText(t, SCHEMA_LIMITS.TAG_MAX_LEN))
        .filter(Boolean),
      keywords: (patch.keywords ?? image.keywords)
        .slice(0, SCHEMA_LIMITS.KEYWORDS_MAX_COUNT)
        .map((k) => sanitizeText(k, SCHEMA_LIMITS.TAG_MAX_LEN))
        .filter(Boolean),
      customValues: patch.customValues ?? image.customValues,
      pageId: patch.pageId ?? image.pageId,
      rowId: patch.rowId ?? image.rowId,
      columnId: patch.columnId ?? image.columnId,
      specialRowIds: (patch.specialRowIds ?? image.specialRowIds).slice(0, SCHEMA_LIMITS.SPECIAL_ROWS_MAX_COUNT),
      isPublic: patch.isPublic ?? image.isPublic,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `images/${image.id}`);
  }
}

export async function toggleImageSpecialRow(image: GalleryImage, specialRowId: string): Promise<void> {
  const exists = image.specialRowIds.includes(specialRowId);
  const next = exists
    ? image.specialRowIds.filter((id) => id !== specialRowId)
    : [...image.specialRowIds, specialRowId].slice(0, SCHEMA_LIMITS.SPECIAL_ROWS_MAX_COUNT);
  await updateImageRecord(image, { specialRowIds: next });
}

export async function deleteImageRecord(image: GalleryImage): Promise<void> {
  try {
    await deleteStoredAsset(image.storagePath, image.storageProvider);
    await deleteDoc(doc(db, 'images', image.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `images/${image.id}`);
  }
}

export async function addTaxonomyItem(name: string, kind: 'category' | 'tag'): Promise<void> {
  const cleanName = sanitizeText(name, SCHEMA_LIMITS.CATEGORY_MAX);
  if (!cleanName) return;
  const id = generateEntityId(kind === 'category' ? 'cat' : 'tag');
  try {
    await setDoc(doc(db, 'taxonomies', id), {
      name: cleanName,
      kind,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `taxonomies/${id}`);
  }
}

export async function deleteTaxonomyItem(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'taxonomies', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `taxonomies/${id}`);
  }
}

export async function addCustomFieldDef(input: {
  label: string;
  fieldType: CustomFieldType;
}): Promise<void> {
  const label = sanitizeText(input.label, 60);
  if (!label) return;
  const key = slugify(label).replace(/-/g, '_').slice(0, 50) || `field_${Date.now()}`;
  const id = generateEntityId('fld');
  try {
    await setDoc(doc(db, 'customFields', id), {
      key,
      label,
      fieldType: input.fieldType,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `customFields/${id}`);
  }
}

export async function deleteCustomFieldDef(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'customFields', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `customFields/${id}`);
  }
}
