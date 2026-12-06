import { useEffect, useState } from 'react';
import { getRedirectResult, onAuthStateChanged, type User } from 'firebase/auth';
import { collection, doc, limit, onSnapshot, query, where } from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  isVerifiedOwner,
  OperationType,
} from '../lib/firebase';
import {
  DEFAULT_SITE_SETTINGS,
  ensureSiteSettingsInitialized,
  INITIAL_LIVE_PAGE,
} from '../services/galleryService';
import type {
  CustomFieldDef,
  GalleryColumn,
  GalleryImage,
  GalleryPage,
  GalleryRow,
  SiteSettings,
  TaxonomyItem,
} from '../types/gallery';

export interface GalleryStoreState {
  authReady: boolean;
  settingsLoaded: boolean;
  dataLoading: boolean;
  user: User | null;
  isOwner: boolean;
  serverVerified: boolean;
  settings: SiteSettings;
  pages: GalleryPage[];
  rows: GalleryRow[];
  columns: GalleryColumn[];
  images: GalleryImage[];
  taxonomies: TaxonomyItem[];
  customFields: CustomFieldDef[];
}

export function useGalleryStore(): GalleryStoreState {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [serverVerified, setServerVerified] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [hasPersistedSettings, setHasPersistedSettings] = useState(false);
  const [settings, setSettings] = useState<SiteSettings>(DEFAULT_SITE_SETTINGS);
  const [pages, setPages] = useState<GalleryPage[]>([]);
  const [rows, setRows] = useState<GalleryRow[]>([]);
  const [columns, setColumns] = useState<GalleryColumn[]>([]);
  const [images, setImages] = useState<GalleryImage[]>([]);
  const [taxonomies, setTaxonomies] = useState<TaxonomyItem[]>([]);
  const [customFields, setCustomFields] = useState<CustomFieldDef[]>([]);
  const [dataLoading, setDataLoading] = useState(false);

  const isOwner = isVerifiedOwner(user);

  // 1. Auth state listener & server-side token verification for owner
  useEffect(() => {
    void getRedirectResult(auth).catch(() => null);
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (isVerifiedOwner(nextUser) && nextUser) {
        try {
          const token = await nextUser.getIdToken();
          const res = await fetch('/api/admin/verify', {
            headers: { Authorization: `Bearer ${token}` },
          });
          setServerVerified(res.ok);
          await ensureSiteSettingsInitialized();
        } catch {
          setServerVerified(false);
        }
      } else {
        setServerVerified(false);
      }
    });
    return unsubscribe;
  }, []);

  // 2. Global settings listener (always readable for global doc)
  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'siteSettings', 'global'),
      (snap) => {
        if (snap.exists()) {
          setHasPersistedSettings(true);
          setSettings({ id: snap.id, ...(snap.data() as Omit<SiteSettings, 'id'>) });
        } else {
          setHasPersistedSettings(false);
          setSettings(DEFAULT_SITE_SETTINGS);
        }
        setSettingsLoaded(true);
      },
      (error) => {
        setSettingsLoaded(true);
        handleFirestoreError(error, OperationType.GET, 'siteSettings/global');
      },
    );
    return unsub;
  }, []);

  // 3. Content listeners: strictly gated on authReady and (isOwner || settings.isPublished)
  useEffect(() => {
    if (!authReady || !settingsLoaded) return;

    if (!isOwner && !settings.isPublished) {
      setPages([]);
      setRows([]);
      setColumns([]);
      setImages([]);
      setTaxonomies([]);
      setCustomFields([]);
      setDataLoading(false);
      return;
    }

    if (!hasPersistedSettings && !isOwner) {
      setPages([INITIAL_LIVE_PAGE]);
      setRows([]);
      setColumns([]);
      setImages([]);
      setTaxonomies([]);
      setCustomFields([]);
      setDataLoading(false);
      return;
    }

    setDataLoading(true);
    let active = true;

    const pagesQuery = isOwner
      ? query(collection(db, 'pages'), limit(200))
      : query(collection(db, 'pages'), where('isVisible', '==', true), limit(200));

    const rowsQuery = isOwner
      ? query(collection(db, 'rows'), limit(500))
      : query(collection(db, 'rows'), where('isPublic', '==', true), limit(500));

    const colsQuery = isOwner
      ? query(collection(db, 'columns'), limit(1000))
      : query(collection(db, 'columns'), where('isPublic', '==', true), limit(1000));

    const imgsQuery = isOwner
      ? query(collection(db, 'images'), limit(1000))
      : query(collection(db, 'images'), where('isPublic', '==', true), limit(1000));

    const taxQuery = isOwner
      ? query(collection(db, 'taxonomies'), limit(300))
      : query(collection(db, 'taxonomies'), where('kind', 'in', ['category', 'tag']), limit(300));

    const fieldsQuery = isOwner
      ? query(collection(db, 'customFields'), limit(100))
      : query(collection(db, 'customFields'), where('fieldType', 'in', ['text', 'url', 'number']), limit(100));

    const unsubPages = onSnapshot(
      pagesQuery,
      (snap) => {
        if (!active) return;
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<GalleryPage, 'id'>) }))
          .sort((a, b) => a.order - b.order);
        setPages(list);
        setDataLoading(false);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'pages'),
    );

    const unsubRows = onSnapshot(
      rowsQuery,
      (snap) => {
        if (!active) return;
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<GalleryRow, 'id'>) }))
          .sort((a, b) => a.order - b.order);
        setRows(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'rows'),
    );

    const unsubCols = onSnapshot(
      colsQuery,
      (snap) => {
        if (!active) return;
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<GalleryColumn, 'id'>) }))
          .sort((a, b) => a.order - b.order);
        setColumns(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'columns'),
    );

    const unsubImgs = onSnapshot(
      imgsQuery,
      (snap) => {
        if (!active) return;
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<GalleryImage, 'id'>) }));
        setImages(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'images'),
    );

    const unsubTax = onSnapshot(
      taxQuery,
      (snap) => {
        if (!active) return;
        setTaxonomies(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TaxonomyItem, 'id'>) })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'taxonomies'),
    );

    const unsubFields = onSnapshot(
      fieldsQuery,
      (snap) => {
        if (!active) return;
        setCustomFields(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CustomFieldDef, 'id'>) })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'customFields'),
    );

    return () => {
      active = false;
      unsubPages();
      unsubRows();
      unsubCols();
      unsubImgs();
      unsubTax();
      unsubFields();
    };
  }, [authReady, settingsLoaded, isOwner, settings.isPublished]);

  return {
    authReady,
    settingsLoaded,
    dataLoading,
    user,
    isOwner,
    serverVerified,
    settings,
    pages,
    rows,
    columns,
    images,
    taxonomies,
    customFields,
  };
}
