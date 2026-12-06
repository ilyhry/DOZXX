# DOZXX Security Specification

## 1. Data Invariants
1. Only the verified Google account `hk1400547@gmail.com` (`email_verified == true`) may create, update, or delete any document in Firestore or upload/delete files in Storage.
2. Visitors have strict read-only access and may only read `pages`, `rows`, `columns`, and `images` when `siteSettings/global.isPublished == true` AND the document itself is public (`isVisible == true` / `isPublic == true`).
3. Every document ID must match `^[a-zA-Z0-9_-]+$` and stay within 128 characters.
4. Every string and array field is strictly bounded in length/size; `createdAt` is immutable on updates and must equal `request.time` on creation; `updatedAt` must equal `request.time` on writes.
5. `rows` must reference an existing `pageId`; `columns` must reference existing `pageId` and `rowId`; `images` must reference existing `pageId`, `rowId`, and `columnId`.

## 2. The Dirty Dozen Adversarial Payloads
1. **Unauthenticated Site Publish**: Anonymous user attempts `setDoc` on `siteSettings/global` with `isPublished: true` -> `PERMISSION_DENIED`.
2. **Non-Owner Google Account Page Create**: Signed-in `attacker@gmail.com` attempts `create` on `pages/page1` -> `PERMISSION_DENIED`.
3. **Unverified Admin Email Spoof**: Signed-in account with `email == 'hk1400547@gmail.com'` and `email_verified == false` attempts write -> `PERMISSION_DENIED`.
4. **Shadow Field Injection**: Owner attempts `create` on `images/img1` with extra undeclared field `adminBypass: true` -> `PERMISSION_DENIED`.
5. **1MB ID Poisoning**: Attempt `create` on `pages/<2000-char-id>` -> `PERMISSION_DENIED`.
6. **Orphaned Row Write**: Owner attempts `create` on `rows/r1` referencing nonexistent `pageId: 'missing-page'` -> `PERMISSION_DENIED`.
7. **Orphaned Image Write**: Owner attempts `create` on `images/i1` referencing nonexistent `columnId: 'missing-col'` -> `PERMISSION_DENIED`.
8. **Unbounded Tags Array**: Attempt `create` on `images/i1` with 30 tags (exceeds max 25) -> `PERMISSION_DENIED`.
9. **Client Timestamp Forgery**: Attempt `create` on `pages/p1` with backdated `createdAt` not matching `request.time` -> `PERMISSION_DENIED`.
10. **Immutable createdAt Tampering**: Attempt `update` on `pages/p1` changing `createdAt` -> `PERMISSION_DENIED`.
11. **Hidden Page Listing by Visitor**: Visitor queries `pages` without `where('isVisible', '==', true)` or when `isPublished == false` -> `PERMISSION_DENIED`.
12. **Hidden Image Scraping by Visitor**: Visitor queries `images` when `isPublic == false` -> `PERMISSION_DENIED`.
