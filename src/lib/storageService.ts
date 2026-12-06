import { deleteObject, getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { auth, isVerifiedOwner, storage } from './firebase';
import { SCHEMA_LIMITS, validateImageFile } from './validation';
import type { StorageProvider } from '../types/gallery';

export interface UploadedAssetResult {
  url: string;
  storagePath: string;
  storageProvider: StorageProvider;
  mimeType: string;
  sizeBytes: number;
}

class ExpressEndpointUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExpressEndpointUnavailableError';
  }
}

function sanitizeClientSvgText(svgText: string): string {
  return svgText
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<script[^>]*\/>/gi, '')
    .replace(/<foreignObject[\s\S]*?>[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<(iframe|object|embed|applet)[\s\S]*?>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(iframe|object|embed|applet)[^>]*\/>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|xlink:href)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"');
}

async function prepareSafeFile(file: File): Promise<File> {
  if (file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg')) {
    const raw = await file.text();
    const cleaned = sanitizeClientSvgText(raw);
    return new File([cleaned], file.name, { type: 'image/svg+xml' });
  }
  return file;
}

function sendXhrUpload(
  file: File,
  idToken: string,
  onProgress?: (pct: number) => void,
): Promise<{ status: number; contentType: string; text: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload');
    xhr.setRequestHeader('Authorization', `Bearer ${idToken}`);
    xhr.setRequestHeader('Accept', 'application/json');

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onload = () => {
      resolve({
        status: xhr.status,
        contentType: (xhr.getResponseHeader('content-type') || '').toLowerCase(),
        text: xhr.responseText || '',
      });
    };

    xhr.onerror = () => {
      reject(new ExpressEndpointUnavailableError('Upload endpoint unreachable.'));
    };

    const formData = new FormData();
    formData.append('file', file);
    xhr.send(formData);
  });
}

async function uploadToExpressFallback(
  file: File,
  initialToken: string,
  getFreshToken: () => Promise<string>,
  onProgress?: (pct: number) => void,
): Promise<UploadedAssetResult> {
  let res = await sendXhrUpload(file, initialToken, onProgress);

  // Retry once with force-refreshed Firebase ID token if 401 came from Express JSON auth middleware
  if (res.status === 401 && res.contentType.includes('application/json')) {
    const freshToken = await getFreshToken();
    res = await sendXhrUpload(file, freshToken, onProgress);
  }

  const trimmed = res.text.trim();
  const looksLikeHtml =
    res.contentType.includes('text/html') ||
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<');

  // If the request hit a static SPA host (e.g. Shared App URL returning index.html 200) or 404/405/502/503,
  // signal caller to use Firestore inline media optimization fallback.
  if (
    looksLikeHtml ||
    res.status === 404 ||
    res.status === 405 ||
    res.status === 501 ||
    res.status === 502 ||
    res.status === 503
  ) {
    throw new ExpressEndpointUnavailableError(
      'Server upload endpoint (/api/upload) is not active on this host.',
    );
  }

  if (res.status >= 200 && res.status < 300) {
    try {
      const data = JSON.parse(res.text) as {
        url?: string;
        storagePath?: string;
        mimeType?: string;
        sizeBytes?: number;
      };
      if (!data.url || !data.storagePath) {
        throw new ExpressEndpointUnavailableError('Incomplete JSON response from upload server.');
      }
      onProgress?.(100);
      return {
        url: data.url,
        storagePath: data.storagePath,
        storageProvider: 'server',
        mimeType: data.mimeType || file.type || 'image/jpeg',
        sizeBytes: data.sizeBytes || file.size,
      };
    } catch (err) {
      if (err instanceof ExpressEndpointUnavailableError) throw err;
      throw new ExpressEndpointUnavailableError('Upload endpoint returned a non-JSON response.');
    }
  }

  try {
    const err = JSON.parse(res.text) as { error?: string };
    throw new Error(err.error || `Upload failed with status ${res.status}`);
  } catch (e) {
    if (e instanceof Error && !e.message.startsWith('Unexpected')) {
      throw e;
    }
    throw new Error(`Upload failed with status ${res.status}`);
  }
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to encode image.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(blob);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
    img.src = src;
  });
}

async function encodeImageForFirestoreFallback(
  file: File,
  onProgress?: (pct: number) => void,
): Promise<UploadedAssetResult> {
  onProgress?.(25);
  const lowerMime = (file.type || '').toLowerCase();
  const normalizedMime =
    lowerMime === 'image/jpg' || lowerMime === 'image/pjpeg'
      ? 'image/jpeg'
      : lowerMime === 'image/x-png'
        ? 'image/png'
        : lowerMime;

  const isRasterSupportedDirectly =
    /^image\/(jpeg|png|webp|gif|avif|bmp)$/.test(normalizedMime);

  // If raster image is already small enough to fit cleanly in Firestore (< ~600 KB binary -> < 820 KB base64)
  if (isRasterSupportedDirectly && file.size <= 580 * 1024) {
    const dataUrl = await readBlobAsDataUrl(file);
    if (dataUrl.length <= SCHEMA_LIMITS.DATA_URL_MAX - 20000) {
      onProgress?.(100);
      return {
        url: dataUrl,
        storagePath: 'firestore-inline',
        storageProvider: 'firestore',
        mimeType: normalizedMime,
        sizeBytes: file.size,
      };
    }
  }

  // Otherwise optimize / resize via canvas to fit cleanly in Firestore (supports SVG, PNG, large JPG, etc.)
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    onProgress?.(55);

    const maxDims = [1600, 1280, 960];
    const qualities = [0.84, 0.72, 0.58];
    const outputFormats = ['image/webp', 'image/jpeg'];

    for (const maxDim of maxDims) {
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const width = Math.max(1, Math.round((img.naturalWidth || 800) * scale));
      const height = Math.max(1, Math.round((img.naturalHeight || 600) * scale));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Browser canvas unavailable for image optimization.');
      ctx.drawImage(img, 0, 0, width, height);

      for (const fmt of outputFormats) {
        for (const q of qualities) {
          const candidate = canvas.toDataURL(fmt, q);
          if (
            candidate.startsWith(`data:${fmt};base64,`) &&
            candidate.length <= SCHEMA_LIMITS.DATA_URL_MAX - 20000
          ) {
            onProgress?.(100);
            const approxBytes = Math.max(1, Math.round((candidate.length * 3) / 4));
            return {
              url: candidate,
              storagePath: 'firestore-inline',
              storageProvider: 'firestore',
              mimeType: fmt,
              sizeBytes: approxBytes,
            };
          }
        }
      }
    }

    throw new Error('Image is too large to store without an active upload server or Firebase Storage bucket.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function tryFirebaseStorageUpload(
  file: File,
  onProgress?: (pct: number) => void,
): Promise<UploadedAssetResult> {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'image';
  const storagePath = `dozxx/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeName}`;
  const storageRef = ref(storage, storagePath);

  return new Promise((resolve, reject) => {
    const task = uploadBytesResumable(storageRef, file, {
      contentType: file.type || 'application/octet-stream',
    });

    let settled = false;
    // Fast-fail if Storage bucket is not provisioned or stalls before first byte
    const stallTimer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        try {
          task.cancel();
        } catch {
          // ignore
        }
        reject(new Error('Firebase Storage unavailable or timed out.'));
      }
    }, 2000);

    task.on(
      'state_changed',
      (snapshot) => {
        if (snapshot.bytesTransferred > 0) {
          window.clearTimeout(stallTimer);
        }
        if (snapshot.totalBytes > 0 && onProgress) {
          onProgress(Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100));
        }
      },
      (error) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(stallTimer);
          reject(error);
        }
      },
      async () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(stallTimer);
        try {
          const url = await getDownloadURL(task.snapshot.ref);
          onProgress?.(100);
          resolve({
            url,
            storagePath,
            storageProvider: 'firebase',
            mimeType: file.type || 'image/jpeg',
            sizeBytes: file.size,
          });
        } catch (err) {
          reject(err);
        }
      },
    );
  });
}

export async function uploadImageAsset(
  rawFile: File,
  onProgress?: (pct: number) => void,
): Promise<UploadedAssetResult> {
  const validationError = validateImageFile(rawFile);
  if (validationError) {
    throw new Error(validationError);
  }

  const user = auth.currentUser;
  if (!user || !isVerifiedOwner(user)) {
    throw new Error('Only the verified owner can upload images.');
  }

  const file = await prepareSafeFile(rawFile);
  const idToken = await user.getIdToken();

  try {
    return await tryFirebaseStorageUpload(file, onProgress);
  } catch {
    onProgress?.(0);
    try {
      return await uploadToExpressFallback(
        file,
        idToken,
        () => user.getIdToken(true),
        onProgress,
      );
    } catch (expressErr) {
      if (expressErr instanceof ExpressEndpointUnavailableError) {
        onProgress?.(10);
        return await encodeImageForFirestoreFallback(file, onProgress);
      }
      throw expressErr;
    }
  }
}

export async function deleteStoredAsset(
  storagePath: string,
  storageProvider: StorageProvider,
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !isVerifiedOwner(user)) {
    throw new Error('Only the verified owner can delete files.');
  }

  if (storageProvider === 'external' || storageProvider === 'firestore') {
    return;
  }

  if (storageProvider === 'firebase') {
    try {
      await deleteObject(ref(storage, storagePath));
    } catch {
      // File may already be deleted from bucket
    }
    return;
  }

  const filename = storagePath.replace(/^uploads\//, '');
  if (!filename) return;
  const idToken = await user.getIdToken();
  await fetch(`/api/files/${encodeURIComponent(filename)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
}
