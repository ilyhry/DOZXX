# DOZXX — Minimalistic Curated Image Gallery Platform

DOZXX is a responsive, dark-theme image gallery platform built with React, Tailwind CSS, Express, Firebase Firestore, Firebase Cloud Storage (with authenticated Express server fallback), and Firebase Google Authentication strictly restricted to `hk1400547@gmail.com`.

---

## 1. Project Structure

- `server.ts` — Express server (port `3000`) serving Vite in development / `dist/` in production, verifying Firebase ID tokens (`verifyIdToken`), validating image uploads (MIME + magic bytes + SVG script sanitization), enforcing path-confined storage under `uploads/`, and serving downloads.
- `firebase-applet-config.json` — Provisioned Firebase web SDK configuration (`projectId`, `firestoreDatabaseId`, `storageBucket`, `authDomain`, `apiKey`).
- `firebase-blueprint.json` — Entity & Firestore collection blueprint synchronized with security rules and TypeScript schemas.
- `firestore.rules` — Hardened Firestore security rules (verified `hk1400547@gmail.com` writes; read-only visitor access for published visible records).
- `storage.rules` — Firebase Cloud Storage security rules (`hk1400547@gmail.com` writes/deletes; 25 MB image limit; public reads under `/dozxx/`).
- `src/lib/firebase.ts` — Firebase App, Auth, Firestore (`firestoreDatabaseId`), Storage initialization, `testConnection()`, and structured error reporting.
- `src/lib/storageService.ts` — Hybrid upload pipeline (Firebase Cloud Storage primary, authenticated Express `/api/upload` fallback).
- `src/services/galleryService.ts` — Atomic Firestore CRUD operations for site settings, pages, rows, columns, images, taxonomies, and custom fields.
- `src/components/` — Modular UI components (`TopBar`, `SearchBar`, `SearchResultsView`, `GalleryCanvas`, `BackgroundLayer`, `LightboxModal`, `ImageUploaderModal`, `OwnerDashboard`, `OwnerAuthModal`, `ErrorBoundary`).

---

## 2. Firebase Configuration

1. Firebase Firestore and Google Authentication are pre-provisioned in `firebase-applet-config.json`.
2. To enable Firebase Cloud Storage as primary binary storage (optional; Express fallback works automatically without it):
   - Open the [Firebase Console](https://console.firebase.google.com/) for project `molten-rush-v8spf`.
   - Navigate to **Build → Storage → Get started**.
   - Publish the rules from `storage.rules`.
3. Ensure **Google** is enabled under **Authentication → Sign-in method** and your deployment domain is added under **Authorized domains**.

---

## 3. Firestore & Storage Security Rules

- `firestore.rules` is deployed to the project's Firestore database and linted with `@firebase/eslint-plugin-security-rules`.
- Visitors have strict **read-only** access and can only list/get `pages`, `rows`, `columns`, and `images` when `siteSettings/global.isPublished == true` and the record is marked public (`isVisible == true` / `isPublic == true`).
- Only `hk1400547@gmail.com` with `email_verified == true` can create, update, or delete any document or upload/delete images.
- Review and customize `firestore.rules` and `storage.rules` before sharing broadly.

---

## 4. Environment Variables

See `.env.example`:
- `GEMINI_API_KEY` — Managed by runtime secrets when AI features are enabled.
- `APP_URL` — Hosting URL injected at runtime.
- No private Firebase service-account keys are required or stored in frontend code; backend ID token verification uses `projectId` from `firebase-applet-config.json`.

---

## 5. Running Locally

```bash
npm install
npm run dev
```

The app runs on `http://localhost:3000`.

---

## 6. Deployment Instructions

### Option A: Cloud Run / Node Hosting (Replit / Render / Cloud Run)
```bash
npm run build
NODE_ENV=production npm start
```
Ensure persistent volume storage is attached to `./uploads` if using the Express upload fallback, or enable Firebase Cloud Storage for stateless container deployments.

### Option B: Firebase Hosting
1. `npm run build`
2. Configure `firebase.json` (`public: "dist"`, SPA rewrite to `/index.html`).
3. `firebase deploy --only hosting,firestore:rules,storage`

---

## 7. Testing Owner vs. Visitor Permissions

1. **Unpublished Visitor State**:
   - Open `/` in an incognito/private browser window.
   - Verify the screen is completely blank dark charcoal (`#09090B`) with no images, navigation, text, or login button.
2. **Owner Authentication**:
   - Navigate to `/admin` or press `Ctrl+Shift+A` (`Cmd+Shift+A` on Mac).
   - Sign in with Google as `hk1400547@gmail.com` → Owner Dashboard opens.
   - Create your first page, add rows/columns, upload images, customize background, and click **Publish Website**.
3. **Non-Owner Google Account Test**:
   - In an incognito window, visit `/admin` and sign in with a different Google account.
   - Verify the UI displays Visitor Session notice with zero edit/delete/upload controls, and Firestore/Express reject any direct write attempt with `403` / `PERMISSION_DENIED`.
4. **Published Visitor Test**:
   - Open `/` in incognito after publishing.
   - Verify visitors can switch pages, search across image names/tags/categories/keywords, open the Lightbox Viewer, and download permitted images without seeing any owner editing controls.
