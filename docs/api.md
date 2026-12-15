# dovivo API: usage notes

The API contract is the [backend contract](../dovivo_backend_contract.pdf), **§7 "Procediments
de l'API (tRPC)"**: the procedure list per sprint (name, type, access, user story) and the
"Contracte API (T-06)" subsection, which replaces the PO backlog's OpenAPI file. The types
themselves are `AppRouter` plus the zod schemas in `src/lib/validators/`.

This page only adds what the frontend needs day to day: how to call the API, how errors map
from the PO backlog's REST codes, and the auth flows. Background: [ADR 0001](./adr/0001-architecture.md),
[ADR 0002](./adr/0002-auth.md).

## How to call the API

| Where                             | Import                                 | Example                                                                                     |
| --------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------- |
| Server Component (default)        | `import { api } from "~/trpc/server"`  | `const p = await api.property.byId({ id })`                                                 |
| Client Component (`"use client"`) | `import { api } from "~/trpc/react"`   | `api.property.list.useQuery({ listingType: "RENT" })` / `api.property.create.useMutation()` |
| Session, server side              | `import { auth } from "~/server/auth"` | `const session = await auth()` → `session?.user.id`, `.role`                                |

- **Inputs** are the zod schemas in `src/lib/validators/` (e.g. `propertyFiltersSchema`,
  `createPropertySchema`, `signUpSchema`). Reuse them in forms (`schema.safeParse(values)`) so
  client and server validate the same way.
- **Types**: `RouterInputs["property"]["create"]` / `RouterOutputs["property"]["list"]` from
  `~/trpc/react`. No hand-written DTOs.
- **superjson**: `Date` fields arrive as `Date` objects, not strings.
- **Money** is always integer cents (`priceCents`). Format in the UI only.
- Never `fetch("/api/trpc/...")` by hand (AGENTS rule 2).
- **Role and name**: `session.user.role` and `session.user.name` from `auth()` are refreshed from
  the DB on every request (the `jwt` callback, ADR 0002), in tRPC and in server components, so a
  profile edit (`user.updateMe`) shows up without signing in again.
- **Listing cards (US-09)**: `property.list` returns `{ items, nextCursor, total }`, where each item
  is a card with only `id`, `title`, `listingType`, `propertyType`, `priceCents`, `currency`,
  `areaM2`, `bedrooms`, `neighborhood`, `city`, `province` and `cover` (`{ url, thumbnailUrl,
alt, width, height }`, or `null` if the listing has no photos). The cover is the photo marked
  `isCover`, or the lowest `position` if none is marked. Only `PUBLISHED`, not deleted listings,
  newest first by default. Next page: pass `nextCursor` back as `cursor` (`undefined` on the last page).
  The `minPriceCents`, `maxPriceCents`, `minBedrooms`, `minBathrooms`, `minAreaM2` and
  `maxAreaM2` filters must be whole numbers from 0 to `DB_INT_MAX` (2,147,483,647); anything
  bigger gives `BAD_REQUEST`.
- **Search filters (US-10)**: every filter of `property.list` is optional and they combine with AND:
  `listingType`, `propertyType`, `minPriceCents` / `maxPriceCents`, `minBedrooms`, `minBathrooms`,
  `minAreaM2` / `maxAreaM2` (bounds included), `hasParking` (only `true` filters: `false` or missing
  means "don't care"), `city` and `neighborhood`. For `province` and `propertyTypes`, see
  [Search preferences](#search-preferences-us-15). A minimum of `0` means "no minimum". Listings
  without m² (or bathrooms) are left out only when an area (or bathrooms) filter is sent. A minimum
  above the maximum is not an error, it just returns nothing. `city` / `neighborhood` must contain a
  letter or number (`"."` is a 400). `total` is the number of listings matching the filters across
  all pages, for the results counter: it comes only on the first page (no `cursor`) and is
  `undefined` on the following ones, so keep the first page's value.
- **Listing detail (US-12)**: `property.byId({ id })` is public. It returns the listing's public
  fields (`id`, `title`, `description`, `listingType`, `propertyType`, `status`, `priceCents`,
  `currency`, `bedrooms`, `bathrooms`, `areaM2`, `floor`, `address`, `neighborhood`, `city`,
  `province`, `postalCode`, `country`, `latitude`, `longitude`, `hasElevator`, `hasParking`,
  `isFurnished`, `publishedAt`, `updatedAt`), `images` and `owner` (`{ id, name, image }`, never
  the email or phone). Internal columns (`ownerId`, `createdAt`, `deletedAt`) are not sent.
  Drafts are visible only to their owner; `RESERVED` and `CLOSED` listings stay visible so shared
  links keep working.
- **Location filters (US-10, US-15)**: `property.list({ city, province, neighborhood })` matches whole names,
  ignoring case, accents and the Catalan middle dot (`"sant marti"` finds `Sant Martí`,
  `"parallel"` finds `Paral·lel`). Send the name as the user typed it; the API normalises it.
  Internally both sides are compared on `citySearch` / `provinceSearch` / `neighborhoodSearch`, which the API fills
  on every write (`propertySearchColumns`) and which are never returned.
- **Listing photos (detail)**: `property.byId` returns the gallery ordered by `position`; each
  image exposes `id`, `url`, `thumbnailUrl`, `alt`, `position`, `isCover`, `width`, `height`.
  `url` and `thumbnailUrl` are full public URLs (use `thumbnailUrl` on cards, `url` on the detail
  page); the database stores the storage key ([ADR 0004](./adr/0004-photo-storage.md)).
- **Soft-deleted listings**: excluded from `list` and `mine`; `byId` and `publish`
  answer `NOT_FOUND`, also for the owner.

## Errors

The first column bridges the PO backlog, which specifies REST status codes; our API returns
the tRPC code in the second column. tRPC sets an HTTP status per code, but batched/streamed
responses may still be `200` overall, so **always read `error.data?.code`**, never the raw status.

| PO backlog HTTP code | tRPC code                   | When                                                                                                                                                                                                  | Frontend                                                                                              |
| -------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 422                  | `BAD_REQUEST` (sent as 400) | Input fails the zod schema                                                                                                                                                                            | `error.data?.zodError?.fieldErrors.<field>` (array of messages); `formErrors` for object-level errors |
| 401                  | `UNAUTHORIZED`              | No session, or the user was blocked/deleted (the session is dropped on the next request)                                                                                                              | Redirect to `/login?callbackUrl=<current path>`                                                       |
| 403                  | `FORBIDDEN`                 | Signed in but not the owner; messaging your own listing; not an admin                                                                                                                                 | Show "not allowed", hide the action                                                                   |
| 404                  | `NOT_FOUND`                 | Missing, soft-deleted (`deletedAt`), or a draft you don't own                                                                                                                                         | `notFound()` in server components / "not found" UI                                                    |
| 409                  | `CONFLICT`                  | Sign-up with an email that already exists (case-insensitive); publishing a listing that isn't a draft; `property.photos.confirm` that couldn't save the photo (not expected, retry with the same key) | Sign-up: "This email is already registered" on the email field; otherwise show the message            |
| 429                  | `TOO_MANY_REQUESTS`         | Sign-up: more than 5 per 15 min from the same IP (only when the IP is known, see `TRUSTED_PROXY_COUNT`); `property.photos.createUpload`: more than 45 upload URLs per hour for the same user          | "Too many attempts, try again later"                                                                  |
| 500                  | `INTERNAL_SERVER_ERROR`     | Bug / DB down                                                                                                                                                                                         | Generic error message                                                                                 |

Sign-in is **not** tRPC. `signIn("credentials", { …, redirect: false })` returns `res.error`
plus `res.code`:

| `res.code`       | When                                                                                                                                                                                    | UI                                      |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `"rate_limited"` | More than 30 failed attempts / 15 min from the IP (only when the IP is known), or 10 failed / 15 min for the email (PO 429). Refused even with the right password until the window ends | "Too many attempts, try again later"    |
| `"credentials"`  | Invalid input, unknown email, wrong password, blocked or OAuth-only account (PO 401)                                                                                                    | One generic "Invalid email or password" |

A blocked user signing in with OAuth (Discord) gets `AccessDenied` instead.
The language and wording of error messages is still pending (contract §7, "Contracte API").

## Auth flows (frontend)

All client helpers come from `next-auth/react`. Details and rationale: [ADR 0002](./adr/0002-auth.md).

**Sign-up (US-01)**: create the account, then sign in with the same credentials.

```tsx
const signUp = api.auth.signUp.useMutation({
  onSuccess: async (_user, { email, password }) => {
    const res = await signIn("credentials", {
      email,
      password,
      redirect: false,
    });
    if (res?.error)
      return setFormError(
        "Account created, but sign-in failed. Try logging in.",
      );
    router.push(callbackUrl);
    router.refresh(); // re-render server components (header) with the new session
  },
});
signUp.mutate({ name, email, password }); // validated by signUpSchema
// signUp.error?.data?.code === "CONFLICT" → duplicate email
// signUp.error?.data?.zodError?.fieldErrors → per-field errors
```

**Sign-in (US-02)**

```tsx
const res = await signIn("credentials", { email, password, redirect: false }); // may throw on network errors
if (res?.code === "rate_limited")
  setFormError("Too many attempts, try again later");
else if (res?.error)
  setFormError("Invalid email or password"); // generic on purpose
else {
  router.push(callbackUrl);
  router.refresh();
}
```

Reference implementations: `src/app/register/register-form.tsx` and `src/app/login/login-form.tsx`.

Password rules for the form: min `PASSWORD_MIN_LENGTH` (8) characters on sign-up and max
`PASSWORD_MAX_BYTES` (72) **bytes** in UTF-8 (accented letters and emoji count double or more),
both exported from `src/lib/validators/auth.ts`. Validating with `signUpSchema` /
`signInSchema` gives the same messages as the server.

**Sign-out (US-03)**: `await signOut({ redirectTo: "/" })`. Clears the session cookie (see the
JWT revocation gap in ADR 0002).

**Who is signed in**: server side `await auth()`; protected pages do
`if (!session) redirect("/login?callbackUrl=/publish")`. Read `callbackUrl` with
`safeCallbackUrl` from `~/app/_lib/safe-callback-url` (same-origin paths only, no open
redirects); never check it by hand with `startsWith("/")`. Full profile data (e.g. `phone`) comes from `user.me` (US-04).

**Edit profile (US-05)**: `api.user.updateMe.useMutation()` with `{ name?, phone? }`, validated by
`updateProfileSchema` from `src/lib/validators/user.ts`. Only the name and the phone are
editable; omitted fields stay unchanged and `phone: ""` (or `null`) clears it. Phones are stored
without spaces or dashes. It returns the same fields as `user.me`, so on success update the cache
with `const utils = api.useUtils()` and `utils.user.me.setData(undefined, updated)` (or call
`utils.user.me.invalidate()`) to show the changes right away. An invalid field gives `BAD_REQUEST` with per-field errors in
`error.data.zodError.fieldErrors` and saves nothing.

**Publish a listing (US-17)**: two calls. `api.property.create.useMutation()` with the form values
(validated by `createPropertySchema`) creates a `DRAFT` that only the owner sees and returns it with
its `id`; then `api.property.publish.useMutation()` with `{ id }` makes it visible in the list and
the search. Photos (US-18) are added between the two calls (see below). Required: `title` (5-120),
`description` (20-5000), `listingType`, `propertyType`, `priceCents` (> 0 and at most
`DB_INT_MAX` = 2,147,483,647, i.e. ~21.47 M€), `address` (3-200), `city` and `province` (2-100).
Optional: `bedrooms` and `bathrooms` (≥ 0), `areaM2` (> 0), `floor` (max 20), `neighborhood`
(max 100), `postalCode` (5 digits starting with a province code, 01-52; spaces are removed) and
the `hasElevator` / `hasParking` / `isFurnished` flags. Whole numbers are capped at `DB_INT_MAX`,
exported from `src/lib/validators/property.ts`. Empty text fields (`""`) and `null` are stored
as `null`. An invalid field gives `BAD_REQUEST` with per-field errors and nothing is created. The
owner is always the signed-in user. Type the form with `CreatePropertyInput` (the input shape,
before the transforms) and validate it with `createPropertySchema` to get the same errors as the
server.

**Listing photos (US-18)**: the browser uploads each file straight to the storage with a signed
URL ([ADR 0004](./adr/0004-photo-storage.md)). Limits live in `src/lib/validators/photo.ts`
(`MAX_PHOTOS_PER_PROPERTY` = 15, `MAX_PHOTO_BYTES` = 5 MB, JPG/PNG): check them before uploading
to show the error at once. Only the owner of a listing that isn't deleted can use these
(`NOT_FOUND` / `FORBIDDEN` otherwise).

1. `api.property.photos.createUpload.useMutation()` with `{ propertyId, mimeType: file.type,
sizeBytes: file.size }` returns `{ key, uploadUrl, headers, expiresAt }`. A wrong type or size
   gives `BAD_REQUEST` with field errors; a 16th photo gives `BAD_REQUEST` with the message
   "A listing can have at most 15 photos.". More than 45 upload URLs in an hour (all the user's
   listings together) gives `TOO_MANY_REQUESTS`. An upload that is never confirmed is deleted
   from the storage about a day later, so ask for a new URL instead of reusing an old key.
2. Upload the file: `fetch(uploadUrl, { method: "PUT", headers, body: file })`. This is the
   storage, not our API (the one `fetch` rule 2 allows). The URL expires in 5 minutes and only
   accepts that exact type and size.
3. `api.property.photos.confirm.useMutation()` with `{ propertyId, key, alt? }` returns the
   photo (same fields as in `byId`). The first photo becomes the cover. If the file isn't really a
   JPG/PNG, is over 5 MB or is damaged, it gives `BAD_REQUEST` with a message to show, and the
   file is discarded: start again from step 1. Calling `confirm` twice with the same key returns
   the same photo, so it is safe to retry after a network error.

Several files can be uploaded and confirmed in parallel (e.g. with `Promise.all`). The server
processes and uploads the copies before locking the listing to register each photo. This gives
them consecutive positions and only the first one becomes the cover. Concurrent calls with the
same key share one gallery entry; always use the URLs returned by the API. If `confirm` returns
`CONFLICT` or a storage request fails, retry with the same upload key.

- `api.property.photos.update.useMutation()` with `{ propertyId, order?, coverImageId? }`:
  `order` lists **every** photo id of the listing once, in the new order; `coverImageId` marks
  the cover (the previous one is unmarked). Returns the whole gallery in the new order.
- `api.property.photos.delete.useMutation()` with `{ imageId }` deletes the photo and its files,
  closes the gap in the positions and, if it was the cover, makes the first photo the cover.
  Returns the remaining gallery.

After any of these, invalidate `property.byId` for the listing (or set its `images` with the
returned gallery).

**My listings (US-19)**: signed-in users only (`UNAUTHORIZED` otherwise). Always the session's
listings: no input says whose.

- `api.property.mine.useQuery()` returns every listing of the user in any status (drafts too),
  last edited first, without pagination. Each item is a listing card (same fields as
  `property.list`, with `cover`) plus `status` (`DRAFT` / `PUBLISHED` / `RESERVED` / `CLOSED`),
  `createdAt`, `updatedAt` and `publishedAt` (`null` for a draft). Deleted listings are not there.
- `api.property.update.useMutation()` with `{ id, ...fields }`: the same fields and rules as
  `property.create` (validate the form with `updatePropertySchema`, type it with
  `UpdatePropertyInput`). It **replaces** the listing: send every field, as an optional field left
  out is cleared (`null`, or `false` for the flags). Status, owner and dates can't be changed
  here; any status can be edited. Returns the updated listing.
- `api.property.delete.useMutation()` with `{ id }`, after the user confirms: soft delete. The
  listing disappears from the search, `byId` (`NOT_FOUND`) and `mine`; favourites show it as
  `UNAVAILABLE` and chats keep it. Returns `{ id }`.
- Both answer `FORBIDDEN` on someone else's listing and `NOT_FOUND` if it is missing or already
  deleted. Afterwards invalidate `property.mine` (and `property.byId` for the listing after an
  edit).

**Favourites (US-14)**: signed-in users only (`UNAUTHORIZED` otherwise: a visitor pressing the
heart is sent to `/login?callbackUrl=<current path>`). Always the session's favourites: no input
says whose.

- `api.favourite.ids.useQuery()` returns the ids of every saved listing (unavailable ones too).
  Load it once after signing in to fill the hearts of the cards and the detail page.
- `api.favourite.add.useMutation()` / `api.favourite.remove.useMutation()` with `{ propertyId }`
  return `{ propertyId, isFavourite }`. Both are idempotent: a double click or a retry is safe.
  `add` answers `NOT_FOUND` if the user couldn't open the listing (missing, deleted, someone
  else's draft). `remove` always works, also for a deleted listing. After either, update
  `favourite.ids` (optimistically or by invalidating it) and invalidate `favourite.list`.
- `api.favourite.list.useInfiniteQuery({ limit? }, { getNextPageParam: (p) => p.nextCursor })`
  returns `{ items, nextCursor }`, newest saved first (20 per page, max 50). Each item is a listing
  card (same fields as `property.list`) plus `savedAt` and `availability`:

  | `availability` | Meaning                                           | UI                                                                                          |
  | -------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------- |
  | `AVAILABLE`    | Published                                         | Normal card                                                                                 |
  | `RESERVED`     | Reserved by the owner                             | Mark it as reserved; the detail page opens                                                  |
  | `CLOSED`       | Sold (`listingType: "SALE"`) or rented (`"RENT"`) | Mark it as sold / rented; the detail page opens                                             |
  | `UNAVAILABLE`  | Deleted by the owner or back to draft             | Mark it "no disponible" and don't link to the detail page (`NOT_FOUND`); offer to remove it |

**Contact the advertiser (US-21)**: `api.conversation.start.useMutation()` with
`{ propertyId, body }`, from the contact form on the listing page. Signed-in users only
(`UNAUTHORIZED` otherwise: send visitors to `loginToContactHref(propertyId)`). Validate the form
with `startConversationSchema` (`~/lib/validators/conversation`), so it gives the same errors
as the server.

- `body` is trimmed and must have 1-2000 characters (`MESSAGE_MAX_LENGTH`). Empty or blank →
  `BAD_REQUEST`, "Write a message." on `fieldErrors.body`.
- Returns `{ conversationId, message: { id, body, createdAt } }`: show the confirmation
  (US-21.F2). Sending again about the same listing adds the message to the same conversation.
- `FORBIDDEN` ("You can't send a message about your own listing.") on the user's own listing:
  better, hide the form when `property.owner.id` is the session's user.
- `NOT_FOUND` if the listing is missing, deleted or someone else's draft (as `property.byId`).
- `TOO_MANY_REQUESTS` ("Too many messages. Please try again later.") past 20 messages per hour
  per user.
- The advertiser gets an email with the message and a link to the listing. If the email fails,
  the message is still saved and the call succeeds: there's no "email failed" error to show.

## Delete my account (US-07)

After explicit confirmation, call `api.user.deleteAccount.useMutation()` with
`{ confirm: true }` (`deleteAccountSchema` / `DeleteAccountInput` from `~/lib/validators/user`).
Only the signed-in account can be deleted. Missing or non-literal confirmation and extra fields
(including a target id) give `BAD_REQUEST`. A missing, blocked or already deleted account gives
`UNAUTHORIZED`. Blocked users cannot sign in to confirm deletion. Their erasure requests
require separate handling by an administrator; this endpoint cannot delete another account.

- **Irreversible:** deletes the account, credentials, tokens, preferences, saved searches,
  favourites, all owned listings (including drafts and soft deletes) and their stored photos.
  Chats disappear for both participants. Reports on deleted listings disappear too.
- Linked contact incidents and remaining moderation records keep their status and history.
  The account links are cleared, along with contact fields and free text written by this user.
- On `{ ok: true }`, clear private cached data, sign out and return home. Auth.js rejects
  all existing sessions on their next request.
- `SERVICE_UNAVAILABLE` means photo cleanup could not finish. The account and photo keys are
  retained, but some files may already be gone. Offer to retry the same mutation; already
  deleted files are harmless. See [ADR 0004](./adr/0004-photo-storage.md#account-deletion-us-07).

## Contact the Dovivo team (US-25)

`api.contact.send.useMutation()` accepts `{ name, email, subject, message }` from visitors
and signed-in users. The server links the message to the current session; do not send a `userId`.
Reuse `sendContactSchema` and `SendContactInput` from `~/lib/validators/contact` in the form.

- All four fields are trimmed and required. Limits: name 100 characters, valid email 254,
  subject 150 and message 5000. For `BAD_REQUEST`, show `error.data?.zodError?.fieldErrors`
  next to the corresponding fields.
- Success returns `{ id }`: the message is saved as `OPEN`. If the session's account was
  deleted, it is saved as a visitor message. Show confirmation immediately: the optional
  email notification runs after the response.
- Five submissions per trusted IP per 15 minutes, per server instance; failed saves do not
  consume quota. On `TOO_MANY_REQUESTS`, ask the user to try again later. When the IP is
  unknown (see `TRUSTED_PROXY_COUNT`), the same limit applies per signed-in user;
  visitors without a trusted IP skip the limit.

## Password recovery (US-08)

Both tRPC mutations are public. Use `forgotPasswordSchema` / `resetPasswordSchema`
and their input types from `~/lib/validators/auth`.

- `auth.forgotPassword({ email })` returns `{ ok: true }`. Show the same confirmation
  for every address, including unknown, OAuth-only and blocked accounts and when delivery fails.
  At most 3 requests per normalized email and 15 per trusted client IP are allowed per
  15 minutes per server instance (`TOO_MANY_REQUESTS`); an unknown IP skips only the IP limit.
- The email links to `${APP_URL}/reset-password?token=...`. Only the latest link works,
  once, for 60 minutes. The form should pass the query parameter unchanged.
- `auth.resetPassword({ token, password })` uses the sign-up password rules. On `{ ok: true }`,
  send the user to sign in with their new password. A successful reset clears the sign-in
  limit for that email only; the IP limit still applies. An unknown, used or expired token,
  or a link for an account that has since been blocked, returns
  `BAD_REQUEST` ("Invalid or expired reset link."): offer to request another link. For schema
  errors, show the per-field messages in `error.data?.zodError?.fieldErrors`.

## Search preferences (US-15)

`preference.get()` and `preference.set(filters)` require a session (`UNAUTHORIZED` otherwise).
Both return the session user's filters, ready to pass to `property.list`. The first read and
a reset give `{ propertyTypes: [] }` with all other filters unset. `set` **replaces** the user's
one configuration: omit a filter to clear it, or send `{}` to reset everything. Update or
invalidate `preference.get` after saving.

Use `setPreferenceSchema` and `SetPreferenceInput` from `~/lib/validators/preference`. All
fields are optional. Unknown keys (including `userId`) and invalid values give `BAD_REQUEST`.

- `listingType`: `SALE` or `RENT`. `propertyTypes`: distinct values from `propertyTypeSchema.options`
  (match any selected type; `[]` means all). On `property.list`, a single `propertyType` wins
  over `propertyTypes` if both are present.
- `minPriceCents`, `maxPriceCents`, `minBedrooms`, `minAreaM2`: integers from 0 to `DB_INT_MAX`.
  When saving preferences the minimum price cannot exceed the maximum (error on `maxPriceCents`).
- `city` and `province`: trimmed names up to 100 characters containing a letter or number.
  Preferences and saved searches keep the spelling for display. Listings and alerts compare
  indexed, normalized keys: `Málaga`, `Malaga` and `málaga` match each other, but not
  `Málaga Norte`. `%`, `_` and `\` are still rejected in province filters.

For the province dropdown (#222), call `preference.provinces({ limit?, cursor? })` with a
session. Start with `{}` (`limit` defaults to 50, integer 1–50). It returns
`{ items: string[], nextCursor: string | undefined }`: distinct province names in ascending
database order from `PUBLISHED`, non-deleted listings across both sale and rent. Different
spellings may appear as separate options even when they match the same listings. Only exact
values accepted by the filter are included. Pass `nextCursor` back unchanged as `cursor`
until it is `undefined`. Invalid inputs give `BAD_REQUEST`.

Use each name verbatim as the option value for `preference.set` and `property.list`; omit
`province` for any province. The list is live. Keep a saved selection visible and removable
even if its last listing disappears or its page hasn't loaded yet. `set` validates the name
without requiring a current listing, so editing other preferences still works.

Apply defaults only on a signed-in user's initial, unfiltered visit. For example, on the server:

```ts
const defaults = await api.preference.get();
const firstPage = await api.property.list({ ...defaults, listingType: "RENT" });
```

Spread explicit filters last (here the `/rent` route overrides the saved operation). Let users
remove a default by omitting it from the effective filters. For visitors, shared links and
explicit searches, pass only the requested filters. `property.list` never loads preferences
itself. It uses the same published, non-deleted listings, first-page `total` and cursor rules
below. Reuse the effective filters on later pages; restart without a cursor if they change.

In the UI the form is at `/preferences`. `/`, `/buy` and `/rent` apply the defaults only when the
URL has no filters (an order alone doesn't count), and `?all=1` shows every home instead. `/buy`
and `/rent` drop the saved prices when the saved operation is the other one: a monthly rent says
nothing about a sale price.

## Sort and load more (US-11)

`property.list` accepts an optional `sort` alongside any US-10 filters. Import
`propertySortSchema` (allowed values: `.options`) and `type PropertySort` from `~/lib/validators/property`.

| `sort`       | Order                                                      |
| ------------ | ---------------------------------------------------------- |
| `NEWEST`     | Publication date, newest first (default)                   |
| `PRICE_ASC`  | Price in cents, lowest first                               |
| `PRICE_DESC` | Price in cents, highest first                              |
| `AREA_DESC`  | Area in m², largest first; listings without area come last |

Ties are broken by listing ID. `total` counts the same matches in every order and is returned
only on the first page. For “load more”, pass the opaque `nextCursor` back unchanged with the
same sort and filters. When the sort or filters change, start without a cursor and replace the
old pages. The cursor remembers the sort value and ID: if its listing disappears or stops
matching the filters, the next page still starts at that position. This is a live list, not
a snapshot. A malformed cursor, a cursor from another sort, or an unknown `sort` returns
`BAD_REQUEST`. A bare cuid from before US-11 is accepted with `NEWEST` only; if that row has
been physically deleted, the legacy cursor has no position to recover and returns an empty page.

## Reserve, close or reopen a listing (US-20)

`api.property.setStatus.useMutation()` takes `{ id, status }` and returns `{ id, status }`.
Reuse `setPropertyStatusSchema`, `settableListingStatusSchema` and `SetPropertyStatusInput`
from `~/lib/validators/property`. Only the signed-in owner can change a listing. To show only the
actions that apply, use `nextListingStatuses(listing.status)` from the same file (it returns `[]` for a
draft); `listingStatusSources` is the same table the server checks.

| Current status | Allowed new status |
| --- | --- |
| `DRAFT` | None here. Use `property.publish` for first publication. |
| `PUBLISHED` | `RESERVED`, `CLOSED` |
| `RESERVED` | `PUBLISHED`, `CLOSED` |
| `CLOSED` | `PUBLISHED` (reopen before reserving again) |

Requesting the current non-draft status succeeds without changing any dates. All transitions
preserve the original `publishedAt`, including reopening. An invalid input (including target
`DRAFT`) gives `BAD_REQUEST`; a disallowed transition gives `CONFLICT`. No session gives
`UNAUTHORIZED`, another owner's listing `FORBIDDEN`, and a missing or soft-deleted listing `NOT_FOUND`.

- **Search and owner dashboard:** `property.list` only shows `PUBLISHED`. Reopening restores the
  listing to search with its original publication date. `property.mine` includes every status.
- **Detail and favourites:** `property.byId` stays public for `RESERVED` and `CLOSED` and returns
  `status`. Use “Reserved”, or for `CLOSED`, “Sold” (`listingType: "SALE"`) / “Rented” (`"RENT"`).
  `favourite.list` keeps the saved listing with `availability: "RESERVED"` / `"CLOSED"`; reopening
  restores `"AVAILABLE"`.
- **Contact:** `RESERVED` still accepts `conversation.start`. For `CLOSED`, hide the contact form:
  `start` returns `CONFLICT` (“This listing is closed and no longer accepts new contacts.”).
  Participants can still use `conversation.reply` in an existing chat.

After success, invalidate `property.mine`, `property.byId({ id })`, `property.list` and
`favourite.list` so cached cards, detail and contact controls reflect the new status.

## My chats (US-22)

All four procedures require a session (`UNAUTHORIZED` otherwise). For the three taking
`conversationId`, a missing chat and one belonging to somebody else both give `NOT_FOUND`.

- `conversation.list({ limit?, cursor? })` → `{ items, nextCursor }`. Each item has `id`,
  `property: { id, title, cover, availability }`, `otherParticipant: { name, image }`,
  `lastMessageAt`, `lastMessage: { senderId, preview }` (first 120 characters), and `unreadCount`
  (incoming unread messages only). Newest activity first, then descending `id`; chats with
  no messages come last and have `lastMessageAt: null` and `lastMessage: null`. Cover and
  availability follow the favourites table above. Soft-deleted listings stay in the inbox
  as `UNAVAILABLE`. Refetch on focus.
- `conversation.messages({ conversationId, limit?, cursor? })` → `{ conversation, items, nextCursor }`.
  The header `conversation` contains `id`, `property` and `otherParticipant` as above. Each
  message is `{ id, senderId, body, createdAt, readAt }`; compare `senderId` with the session
  user id for outgoing bubbles. The first page contains the **latest** messages, displayed
  oldest first (`id` ascending breaks timestamp ties). Prepend subsequent pages to load
  older history. Poll the first page every few seconds while the chat is open and focused.
  Reading this query does not change `readAt`.
- `conversation.reply({ conversationId, body })` → the saved message, same shape as in `items`.
  `conversationReplySchema` trims and validates `body` (1–2000 characters; `BAD_REQUEST`).
  `reply` allows 120 replies/hour per user across all chats. This is separate from the
  20 contacts/hour via `start`; exceeding either quota gives `TOO_MANY_REQUESTS` on that procedure.
  An unavailable listing can still receive replies in an existing chat. On success refresh
  the newest messages and inbox. A reply triggers an email to the other participant after the
  response, with the listing title, sender's name, a short preview and a link to
  `/chats/<conversationId>`, unless the recipient already knows about it:
  - they read one of the sender's messages less than 5 minutes before it (they have the chat
    open), or
  - an earlier unread reply from that sender already got an email (they haven't come back yet).

  Unread replies sent while the chat was open got no email and don't stop a later one: if the
  recipient closes the chat and the sender writes again 5 minutes or more after their last read,
  that reply sends the email. A recipient without an email address is skipped. Email failures
  do not affect the reply.
- `conversation.markRead({ conversationId, upToMessageId? })` → `{ count }`, the number newly marked.
  After displaying a page or poll result, pass the id of the newest message shown (from either
  participant). Only unread incoming messages through that message in `(createdAt, id)` order,
  inclusive, are marked. Later messages stay unread. An unknown id or one from another chat
  returns `NOT_FOUND` and marks nothing. Omitting the id marks **all** current incoming unread
  messages. Repeating the same acknowledgement preserves existing read timestamps. Invalidate
  the inbox unread count after marking.

Both queries default to 20 items (max 50). Pass `nextCursor` back unchanged as `cursor`
(`undefined` at the end); it includes a `Date` transported by superjson and an id for ties
(`lastMessageAt` can be `null` for the inbox). Use `getNextPageParam: (p) => p.nextCursor`.

## Saved searches (US-16)

All four `savedSearch` procedures require a session (`UNAUTHORIZED` otherwise). The owner
always comes from the session. A missing search and another user's search both give
`NOT_FOUND` on update or delete. Reuse the schemas in `~/lib/validators/saved-search`.

- `savedSearch.create({ name, filters, alertsEnabled? })` returns the saved search. The
  trimmed name must be 1–100 characters. `filters` uses `savedSearchFiltersSchema` from
  `~/lib/validators/property` on write and read: the same filters as `property.list`, with
  `sort`, `limit` and `cursor` stripped. `{}` matches all listings. Alerts default to `true`.
  Each account can save up to `MAX_SAVED_SEARCHES` (20), including paused searches.
  At the limit, `BAD_REQUEST` asks the owner to delete a search first.
- `savedSearch.list({ limit?, cursor? })` returns `{ items, nextCursor }`, newest creation
  first, then descending id. Default 20, maximum 50. Pass `nextCursor` (`{ createdAt, id }`
  with a superjson `Date`) back unchanged; `undefined` means the end. Each item and both
  write responses contain `id`, `name`, `filters`, `alertsEnabled`, `lastAlertedAt`,
  `createdAt` and `updatedAt`.
  A stored search that no longer validates has `filters: null`. Keep it visible for repair
  or deletion, but never run it as an unrestricted search. Other items remain usable.
- `savedSearch.update({ id, name?, filters?, alertsEnabled? })` changes at least one field.
  `filters` replaces the whole filter set. To pause, send only `{ id, alertsEnabled: false }`.
  Resuming (`false` → `true`) starts from the time of reactivation: listings published
  during the pause are skipped. Editing an active search or sending `true` again preserves
  the checkpoint. `lastAlertedAt` can thus be a resumption time, not a delivery receipt.
- `savedSearch.delete({ id })` returns `{ id }`. After any change invalidate `savedSearch.list`.
  Invalid inputs give `BAD_REQUEST`.

In the UI "Save this search" opens `/saved-searches/new` with the filters in its URL, so they
survive signing in, and `/saved-searches` lists and manages them. A saved search opens again on
`/`, `/buy` or `/rent`, whose URL also accepts several types (`type=apartment,house`) and
`province`. The UI requires at least one effective filter (zero minima do not count) and
rejects inverted price or area ranges, although the API accepts `{}`. Price limits in links
are in euros with up to two decimal places, e.g. `maxPrice=900.01` for 90001 cents.

## Assistant (US-24)

`api.assistant.chat.useMutation()` answers questions about how dovivo works, from a FAQ
(`src/server/services/assistant-faq.ts`). Signed-in users only (`UNAUTHORIZED` otherwise).
Show a notice that the user is talking to an AI.

- Input `{ messages }`: the whole conversation, kept by the widget (the server stores nothing).
  Roles alternate `user` / `assistant`, starting and ending with `user`; at most 20 messages
  of 1–1000 characters each. Reuse `assistantChatSchema` from `~/lib/validators/assistant`.
  When the conversation reaches the limit, offer to start a new one.
- Output `{ reply, suggestContact, listings }`. Append `reply` as the assistant's message. When
  `suggestContact` is `true` the FAQ didn't cover the question: show a link to the contact
  form (US-25).
- `listings` (US-24.B2): when the user looks for a home, the assistant searches the published
  listings with `property.list`'s filters and returns up to 2, cheapest first unless asked
  otherwise. Same card shape as `property.list` items; show them under the reply, linking to
  `/properties/<id>`. They come from the search, not from the model's text. Empty otherwise.
- Errors: `PRECONDITION_FAILED` when the assistant is turned off on this server
  (`ASSISTANT_PROVIDER` empty); `TOO_MANY_REQUESTS` past 30 messages per user per day (per
  server instance); `INTERNAL_SERVER_ERROR` when the model didn't answer (the message can be
  retried, and doesn't count towards the quota). Keep what the user typed in all cases.
- Answers take a few seconds (a search takes two model calls): show a loading state and
  disable sending meanwhile.

## Running saved search alerts (US-16)

On a long-lived Next.js Node server, `src/instrumentation.ts` starts one timer per process
when `SMTP_HOST` is configured ([SMTP setup](./adr/0005-email.md)). Set `APP_URL` to the
public app URL for listing links. Locally, use the `.env.example` Mailpit settings, run
`pnpm mail:up` and `pnpm dev`, save a search, publish a matching listing and check
<http://localhost:8025>. Allow at least two minutes. There is no HTTP trigger; the server
must stay running. The timer skips overlapping ticks, builds, tests and Edge runtimes.

On Azure App Service enable **Always On** before relying on scheduled delivery. Otherwise
idle periods can unload Node and delay alerts until the next request. Verify the staging
instance count (one expected), SMTP sandbox and public URL as part of deployment (#236).
Each extra instance runs its own timer; row locks coordinate delivery. If the plan does
not support Always On, arrange an external scheduler before enabling continuous delivery.
Both email formats link to `${APP_URL}/saved-searches`, the signed-in management page
specified in #226. Deploy that route before sending alerts to end users.

Each minute the worker scans the next 25 enabled searches by id, wrapping at the end.
It skips blocked accounts and missing email addresses. For each search it locks the row
(`FOR UPDATE SKIP LOCKED`), rechecks eligibility and applies `propertyListWhere`. Only
available, non-deleted listings from unblocked owners published strictly after the search
was created qualify. A one-minute delay lets publications commit. Each email links up to
100 matches in ascending `(publishedAt, id)` order.

`lastAlertedAt` starts at `null`. Resuming a paused search sets it to the reactivation
time and clears the listing id, excluding the paused interval. After an accepted email
it records the latest included publication timestamp and listing id, so the next pass
resumes strictly after that pair even if hundreds of listings share a millisecond or the
last listing was deleted. Older checkpoints without an id exclude the entire recorded
millisecond. Empty results and failed sends leave both values untouched. Another worker skips
a locked search; failed searches retry on the next pass. SMTP and PostgreSQL cannot commit
atomically: if SMTP accepts a message but confirmation or the DB commit fails, it can be
delivered again.

## Open points

Pending decisions already listed in contract §10 and in §7 "Contracte API (T-06)" are not
repeated here. These are extra gaps between the contract and the PO backlog:

| #   | Topic                                                                                                                                                                                                                                                                                | Status                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------- |
| 1   | **Page size**: `property.list` caps `limit` at **50** (default 20, contract §7); the PO backlog asks for `per_page` max **100**. Tied to contract §10 #5 (cursor vs numbered pages).                                                                                                 | Pending PO confirmation |
| 2   | **Publish immediately or draft first** (US-17): the contract creates a `DRAFT` (`property.create`) and makes it visible with `property.publish`; the PO's `POST /api/properties` may expect the listing to be visible right after creation. Can be solved in the UI by calling both. | Pending PO confirmation |
| 3   | **Soft-deleted listing detail**: contract §7 only lists `NOT_FOUND` for `property.byId` when the listing is missing or someone else's draft. We also return `NOT_FOUND` when `deletedAt` is set (PO US-12), even for the owner.                                                      | Confirmed (US-12, #41)  |
| 4   | **Editable profile fields** (US-05): contract §7 says `user.updateMe` edits "nom, email i telèfon"; the PO subtask (#21) only allows the **name** and the **phone**. We follow #21: the email can't be changed.                                                                      | Contract to update      |
