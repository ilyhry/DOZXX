import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';

const PORT = 3000;
const OWNER_EMAIL = 'hk1400547@gmail.com';
const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB
const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// Load Firebase projectId from provisioned config (no private key needed for verifyIdToken)
const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
let firebaseProjectId = '';
if (fs.existsSync(configPath)) {
  try {
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
    if (raw.projectId && raw.projectId !== 'remixed-project-id') {
      firebaseProjectId = raw.projectId;
    }
  } catch {
    // Ignore malformed config at boot; auth middleware will reject safely
  }
}

const adminApp = firebaseProjectId
  ? (getApps().length ? getApp() : initializeApp({ projectId: firebaseProjectId }))
  : null;

interface AuthenticatedRequest extends Request {
  ownerEmail?: string;
  ownerUid?: string;
}

const ALLOWED_MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'image/avif': 'avif',
  'image/bmp': 'bmp',
};

const EXT_TO_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
};

function matchesImageMagicBytes(buf: Buffer, mime: string): boolean {
  if (buf.length < 4) return false;
  if (mime === 'image/jpeg' || mime === 'image/jpg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mime === 'image/png') {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (mime === 'image/gif') {
    const header = buf.subarray(0, 6).toString('ascii');
    return header === 'GIF87a' || header === 'GIF89a';
  }
  if (mime === 'image/webp') {
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (mime === 'image/bmp') {
    return buf[0] === 0x42 && buf[1] === 0x4d;
  }
  if (mime === 'image/avif') {
    return buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp';
  }
  if (mime === 'image/svg+xml') {
    const text = buf.toString('utf8').trim().toLowerCase();
    return text.includes('<svg');
  }
  return false;
}

function sanitizeSvgBuffer(buf: Buffer): Buffer {
  let svg = buf.toString('utf8');
  // Remove script tags, event handlers, foreignObject, embedded objects, and javascript: URIs
  svg = svg.replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '');
  svg = svg.replace(/<script[^>]*\/>/gi, '');
  svg = svg.replace(/<foreignObject[\s\S]*?>[\s\S]*?<\/foreignObject>/gi, '');
  svg = svg.replace(/<(iframe|object|embed|applet)[\s\S]*?>[\s\S]*?<\/\1>/gi, '');
  svg = svg.replace(/<(iframe|object|embed|applet)[^>]*\/>/gi, '');
  svg = svg.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  svg = svg.replace(/(href|xlink:href)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"');
  return Buffer.from(svg, 'utf8');
}

function resolveSafeUploadPath(filename: string): string | null {
  if (!/^[a-zA-Z0-9._-]+$/.test(filename)) {
    return null;
  }
  const resolved = path.resolve(UPLOADS_DIR, filename);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

async function requireOwnerAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!adminApp) {
      res.status(503).json({ error: 'Firebase project is not configured on the server.' });
      return;
    }
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication token required.' });
      return;
    }
    const idToken = authHeader.slice('Bearer '.length).trim();
    if (!idToken) {
      res.status(401).json({ error: 'Empty authentication token.' });
      return;
    }
    const decoded = await getAuth(adminApp).verifyIdToken(idToken);
    if (decoded.email !== OWNER_EMAIL || decoded.email_verified !== true) {
      res.status(403).json({ error: 'Forbidden: verified owner access required.' });
      return;
    }
    req.ownerEmail = decoded.email;
    req.ownerUid = decoded.uid;
    next();
  } catch (err) {
    console.warn('[DOZXX auth] verifyIdToken failed:', err instanceof Error ? err.message : err);
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: 20,
  },
});

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/admin/verify', requireOwnerAuth, (req: AuthenticatedRequest, res) => {
    res.json({
      verified: true,
      email: req.ownerEmail,
      uid: req.ownerUid,
    });
  });

  app.get('/api/storage/stats', requireOwnerAuth, (_req, res) => {
    try {
      const entries = fs.readdirSync(UPLOADS_DIR, { withFileTypes: true });
      let fileCount = 0;
      let totalBytes = 0;
      for (const entry of entries) {
        if (entry.isFile()) {
          const full = path.resolve(UPLOADS_DIR, entry.name);
          if (full.startsWith(UPLOADS_DIR + path.sep)) {
            fileCount += 1;
            totalBytes += fs.statSync(full).size;
          }
        }
      }
      res.json({ serverFileCount: fileCount, serverTotalBytes: totalBytes });
    } catch {
      res.status(500).json({ error: 'Failed to read server storage statistics.' });
    }
  });

  app.post('/api/upload', requireOwnerAuth, upload.single('file'), (req: AuthenticatedRequest, res) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'No image file provided.' });
      return;
    }

    let mime = file.mimetype.toLowerCase();
    if (mime === 'image/pjpeg') mime = 'image/jpeg';
    if (mime === 'image/x-png') mime = 'image/png';
    if (!ALLOWED_MIME_EXTENSIONS[mime]) {
      const origExt = path.extname(file.originalname || '').toLowerCase();
      if (EXT_TO_MIME[origExt]) {
        mime = EXT_TO_MIME[origExt];
      }
    }

    const ext = ALLOWED_MIME_EXTENSIONS[mime];
    if (!ext) {
      res.status(400).json({ error: 'Unsupported file format. Allowed: JPG, JPEG, PNG, WEBP, GIF, SVG, AVIF, BMP.' });
      return;
    }

    if (!matchesImageMagicBytes(file.buffer, mime)) {
      res.status(400).json({ error: 'File contents do not match a valid image signature.' });
      return;
    }

    const finalBuffer = mime === 'image/svg+xml' ? sanitizeSvgBuffer(file.buffer) : file.buffer;
    const filename = `${Date.now()}-${crypto.randomUUID()}.${ext}`;
    const destPath = resolveSafeUploadPath(filename);
    if (!destPath) {
      res.status(400).json({ error: 'Invalid upload destination.' });
      return;
    }

    fs.writeFileSync(destPath, finalBuffer);
    res.status(201).json({
      url: `/api/files/${filename}`,
      storagePath: `uploads/${filename}`,
      mimeType: mime === 'image/jpg' ? 'image/jpeg' : mime,
      sizeBytes: finalBuffer.length,
    });
  });

  app.get('/api/files/:filename', (req, res) => {
    const rawName = String(req.params.filename || '');
    const safePath = resolveSafeUploadPath(rawName);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    const ext = path.extname(rawName).toLowerCase();
    const mime = EXT_TO_MIME[ext] || 'application/octet-stream';
    res.setHeader('Content-Type', mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    if (ext === '.svg') {
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    }
    res.sendFile(safePath);
  });

  app.get('/api/download/:filename', (req, res) => {
    const rawName = String(req.params.filename || '');
    const safePath = resolveSafeUploadPath(rawName);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    const requestedTitle = typeof req.query.name === 'string'
      ? req.query.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80)
      : '';
    const ext = path.extname(rawName).toLowerCase();
    const downloadName = requestedTitle ? `${requestedTitle}${ext}` : rawName;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.download(safePath, downloadName);
  });

  app.delete('/api/files/:filename', requireOwnerAuth, (req, res) => {
    const rawName = String(req.params.filename || '');
    const safePath = resolveSafeUploadPath(rawName);
    if (!safePath) {
      res.status(400).json({ error: 'Invalid filename.' });
      return;
    }
    if (fs.existsSync(safePath)) {
      fs.unlinkSync(safePath);
    }
    res.json({ deleted: true });
  });

  // Error handler for Multer file size / count rejections
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ error: 'Image exceeds the 25 MB upload limit.' });
        return;
      }
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DOZXX server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((error) => {
  console.error('Failed to start DOZXX server:', error);
  process.exit(1);
});
