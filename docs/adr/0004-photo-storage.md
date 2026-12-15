# ADR 0004: Photo storage and upload flow

- **Status:** Proposed (to confirm in the US-18 backend PR review)
- **Date:** 2026-11-18
- **Task:** T-10 ("Emmagatzematge d'imatges") · covers US-18 (#57: #58, #59, #60)
- **See also:** [backend contract](../../dovivo_backend_contract.pdf) §4 (`PropertyImage`),
  §5 (cascades), §7 (`property.photos.*`), §10 #7; [ADR 0001](./0001-architecture.md)

## Context

- US-18: up to 15 JPG/PNG photos per listing, 5 MB each; choose the cover, delete photos; photos
  shown optimised in the list and on the detail page.
- tRPC has no multipart (ADR 0001). The contract recommends a storage with **signed URLs** and a
  `createUpload` → upload → `confirm` flow (§7), and §10 #7 proposes "S3, R2...".
- The app runs as one container on Azure App Service, whose disk is not persistent: files can't
  live next to the app.

## Decision

### Storage: any S3-compatible bucket

The backend talks the S3 API (`@aws-sdk/client-s3`), configured with `S3_*` env vars
(`.env.example`, `src/env.js`). The same code works with AWS S3, Cloudflare R2 or another
S3-compatible service, so the choice of provider for staging is a devops decision, not a code
change. The variables are optional: without them photo procedures answer `INTERNAL_SERVER_ERROR`
("Photo storage is not configured.") and accounts with stored files cannot be deleted (see below).

Locally, `pnpm storage:up` starts **RustFS** (S3-compatible) in Docker Compose and
`pnpm storage:setup` creates the bucket with public reads, CORS and the lifecycle rule for
uploads never confirmed (see below). Not MinIO: it no longer publishes Docker images.

The bucket is **publicly readable**: photos are as public as the listings. Uploads are only
possible with a signed URL.

### Upload flow

1. `property.photos.createUpload({ propertyId, mimeType, sizeBytes })`: owner only; JPG/PNG,
   ≤ 5 MB, fewer than 15 photos, at most 45 URLs per user per hour. Returns a key
   `uploads/<propertyId>/<uuid>.<jpg|png>` and a signed `PUT` URL valid for 5 minutes.
   `Content-Type` and `Content-Length` are part of the signature, so the storage refuses another
   type or size.
2. The browser `PUT`s the file straight to the storage. Photos never pass through our server on
   the way in.
3. `property.photos.confirm({ propertyId, key, alt? })`: owner only; the key must be one made for
   that listing. The server downloads the file and with **sharp**:
   - checks the real content is JPG/PNG (not the declared type), at most 5 MB and 40 MP;
   - saves a re-encoded copy (upright from EXIF, ≤ 1920 px, **no metadata**: EXIF can carry GPS
     and camera data) as `properties/<propertyId>/<uuid>-<attempt>-display.<jpg|png>`;
   - makes a WebP thumbnail inside 640×480 for the cards (US-18.B2),
     `properties/<propertyId>/<uuid>-<attempt>-thumb.webp`.

   The two `PUT`s share a 20 s deadline starting immediately before the first upload. Both finish
   **before** the database transaction starts. Under the listing lock, `confirm` checks ownership
   again, looks for a duplicate and enforces the limit before inserting the `PropertyImage` at
   the next position (the first photo becomes the cover). All storage cleanup runs outside the
   transaction. The signed URL can only replace the browser upload, which is deleted after
   registration or if the file is invalid.

   The upload UUID and extension identify the photo, including older keys without `<attempt>`.
   Each attempt gets its own random UUID so two requests can neither overwrite each other's
   copies nor delete them on failure. A duplicate returns the registered photo and discards its
   own copies. On a failed `PUT` or rollback, remove both attempted keys, keeping the browser
   upload for retry unless the listing is gone or full. If commit status is uncertain, check
   the saved key before deleting anything.

### Uploads never confirmed (#108)

An owner could ask for upload URLs and `PUT` files without ever calling `confirm`, and uploads
that fail or are abandoned also stay in the bucket, which is paid by space. Two limits:

- **Lifecycle rule** on the bucket: objects under `uploads/` expire after **1 day**
  (`PENDING_UPLOAD_EXPIRATION_DAYS`). Only pending uploads live there; published photos are under
  `properties/`, so the rule can never delete a file of a `PropertyImage`. It's standard S3
  (`PutBucketLifecycleConfiguration`), done by the bucket itself, so there's no cron job in the
  app. `pnpm storage:setup` adds it (rule id `dovivo-expire-pending-uploads`) and keeps the
  bucket's other rules. AWS S3 and R2 support it, and the local RustFS accepts it. Expiry runs
  about once a day, so a file can stay up to ~2 days.
- **Rate limit** on `createUpload`: 45 URLs per user per hour (`photoUploadRateLimiter`,
  [ADR 0002](./0002-auth.md#rate-limiting-srcserverservicesrate-limitts)), counted only when a
  URL is given. Per user, not per listing, so spreading uploads over several listings doesn't
  help. Together with the rule, this bounds what one account can store (45 × 5 MB an hour, each
  file gone a day later).

### Database

`PropertyImage.url` and `thumbnailUrl` store the **key**, and the API returns
`${S3_PUBLIC_URL}/${key}`: the public address (CDN, custom domain) can change without a data
migration. Seed photos are full `https://` URLs and are returned as they are.

Invariants kept by the API (contract §3/§4): positions are `0..n-1` without gaps and a listing
with photos has exactly one cover. Reordering moves every photo to negative positions first,
because `(propertyId, position)` is unique and not deferrable. `confirm`, `update` and `delete`
lock the listing's row (`SELECT ... FOR UPDATE`) in their transaction, so changes to one
listing's photos run one after another: uploads confirmed in parallel get consecutive positions,
only one becomes the cover, and the 15 limit holds.

### Account deletion (US-07)

`user.deleteAccount` locks the session user first, preventing new listings from referencing
it, then locks **all** its listings in id order. If account deletion wins the listing lock,
`confirm` finds no listing and removes its generated pair and the original upload. If `confirm`
wins, the next query after locking sees the new image (PostgreSQL `READ COMMITTED`).

Before the cascade, collect the distinct `url` and `thumbnailUrl` keys of every owned listing,
including drafts and soft deletes. Only direct files under the matching `properties/<id>/`
prefix qualify; external URLs never go to storage. Pending `uploads/` still expire by lifecycle.
Stage the database changes, then delete files in batches of at most 1,000 **before commit**.
Even an HTTP 200 response can contain `Errors` for individual keys. Missing configuration
when keys exist, request failures or partial failures abort the transaction. This preserves
the account and the full key set so the user can retry; S3 ignores missing objects.

## Consequences

**Positive**

- No upload traffic or temporary files on the app server; the 5 MB limit is enforced by the
  storage itself.
- Provider-agnostic, with a local stack that works the same on Linux, macOS and Windows.
- The detail page and the cards get lighter images without original metadata.

**Negative / trade-offs**

- `confirm` downloads and processes each photo (a few hundred ms, ≤ 5 MB in memory). Concurrent
  retries can upload redundant copies. Cleanup is best effort: a crash, failed deletion or
  unverifiable commit can leave unreferenced files under `properties/`, outside the lifecycle rule.
- Uploads never confirmed stay in the bucket for 1-2 days, until the lifecycle rule deletes
  them. Every bucket (staging, production) needs that rule: run `pnpm storage:setup` with its
  `S3_*` values, or add it in the provider's dashboard (prefix `uploads/`, expire after 1 day).
  The upload rate limit is in memory, per instance (same limitation as in ADR 0002).
- Storage cannot roll back: on a partial failure or failed commit some photos can already be
  missing until the user retries account deletion. Only the account deletion transaction holds
  locks during storage I/O (30 s transaction timeout, 20 s deadline for all batches). This avoids a queue
  for the MVP; very large accounts or slow buckets may need a durable cleanup worker later.
- Staging needs a bucket, its keys in the App Service settings and CORS for the staging origin
  (`S3_CORS_ORIGINS` + `pnpm storage:setup`, or the provider's dashboard).
- The full Docker Compose stack (`docker compose up`) doesn't wire the app to the local storage:
  signed URLs must use an address the browser can reach. Use `pnpm dev` for photos.

## Staging setup

Staging uses a **Cloudflare R2** bucket (S3-compatible, free tier). The bucket
`dovivo-photos-staging` lives in the devops member's (Martí) Cloudflare account: ask them for any
change to it.

The app reads these variables from the App Service settings (Azure → `dovivo-staging` →
Environment variables), never from the repository:

| Variable                                    | Value in staging                                                     |
| ------------------------------------------- | -------------------------------------------------------------------- |
| `S3_ENDPOINT`                               | `https://<account-id>.r2.cloudflarestorage.com` (without the bucket) |
| `S3_REGION`                                 | `auto`                                                               |
| `S3_BUCKET`                                 | `dovivo-photos-staging`                                              |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | R2 API token with _Object Read & Write_ on this bucket only          |
| `S3_FORCE_PATH_STYLE`                       | `false`                                                              |
| `S3_PUBLIC_URL`                             | the bucket's public `https://pub-….r2.dev` URL                       |

Configured by hand in the Cloudflare dashboard (bucket → Settings), not with `pnpm storage:setup`:

- **Public Development URL**: enabled, so photos are publicly readable.
- **CORS Policy**: allowed origin is exactly the staging origin (no trailing slash); methods `PUT`,
  `GET` and `HEAD`; allowed headers `*`. The browser's `PUT` sends `Content-Type` (signed in
  `createUpload`), which triggers a preflight `OPTIONS` request: without `AllowedHeaders` the upload
  fails with a CORS error. Max age 3600 s.
- **Object Lifecycle Rules**: not created yet; add it once [#110](https://github.com/UB-ES-2026-B1/dovivo/pull/110)
  is merged, because that PR is what moves pending uploads under the `uploads/` prefix (today they go
  to `properties/<id>/`). The rule deletes `uploads/` after 1 day. Never apply it to `properties/`:
  it would delete the published photos. Until then, uploads that are never confirmed stay in the
  bucket.

The `r2.dev` URL is rate-limited and meant for development. A production setup should connect a
custom domain to the bucket.

To rotate the keys: create a new token in R2 → Manage API Tokens, update the two `S3_*` key
variables in Azure, then delete the old token.
