# Insta Archive

A personal web app that turns your saved Instagram posts, carousels and reels into an organized, searchable archive, and keeps your own reason for saving each one.

## MVP direction

1. **Import/capture:** load your Instagram "Download your information" JSON export (the source of truth). Fetching public media is a separate step that may fail without breaking the import.
2. **AI first pass:** suggest organization that adds to your original context. The AI never guesses why you saved something.
3. **Human review:** you check and edit what the AI suggested.
4. **Archive/search:** browse and find what you saved.

A carousel is one item with ordered media. A reel is one item, possibly with extracted frames.

## Stack

Next.js (App Router) and strict TypeScript. SQLite for metadata and the local filesystem for media. AI runs behind a provider abstraction; Claude is the first provider.

## Status

An Instagram export can be imported into the SQLite archive. Media can be retrieved in controlled, resumable batches (single images, carousels, and Reels as video or sampled frames). AI enrichment exists as a small-batch experiment. There is no search or archive UI yet.

## Development

```bash
npm install
cp .env.example .env.local   # fill in values when features need them
npm run dev                  # http://localhost:3000, this computer only
npm run lint
npm run typecheck
npm test
npm run build
```

The `dev`, `start`, `dev:demo` and `start:demo` scripts listen on `127.0.0.1` only, so other devices on your Wi-Fi can't open your archive. To reach it from another device on purpose, run `npx next start -H 0.0.0.0` yourself.

## Accounts

The web app needs you to sign in, with an email and password or with Google. It's invite-only.

- **First time:** put your email in `.env.local` as `ADMIN_EMAIL`, and `SIGN_IN_LINK_DELIVERY=show`. Open the app, choose **Forgot password?**, enter that email, and the link to set your password appears on the page (on your own computer; anywhere else it's emailed). The admin account owns the archive imported before accounts existed (owner `local`), so the CLIs' default `--owner-id local` still means your archive.
- **Inviting someone:** Account → New invite link. Each link works once, for one person, for 14 days, and gives them their own separate, empty archive. They create their account with an email and password, or with Google.
- **Forgot password:** a one-time link (15 minutes) to choose a new one, which also signs out every other device. Shown on the page on your own computer; anywhere else emailed through Resend (`RESEND_API_KEY`, `SIGN_IN_EMAIL_FROM` and `APP_URL`, which every emailed link starts with). The page answers the same whether or not the email has an account.
- **Passwords** are at least 10 characters and stored only as salted scrypt hashes. After 10 wrong passwords in 15 minutes, that email has to wait.
- **Google:** with `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` set (an OAuth "Web application" client whose redirect URI is `<app>/sign-in/google/callback`), sign-in also offers "Continue with Google", with the same invite rules.
- **Sessions** last 30 days. Only hashes of sign-in links, sessions and invites are stored.
- The demo archive (`dev:demo`, `start:demo`) has no accounts.

## Personal and demo archives

The app works on one of two archives, chosen by `ARCHIVE_DATA_SOURCE` (`src/config/data-source.ts`):

| | Personal (default) | Demo |
|---|---|---|
| Select | nothing to set | `ARCHIVE_DATA_SOURCE=demo` (the `*:demo` scripts set it) |
| Database | `DATABASE_PATH` (`./data/insta-archive.sqlite`) | `DEMO_DATABASE_PATH` (default `./demo-data/archive.sqlite`) |
| Media | `MEDIA_STORAGE_DIR` (`./data/media`) | `DEMO_MEDIA_STORAGE_DIR` (default `./demo-data/media`) |

```bash
npm run dev                    # personal archive, http://localhost:3000 (unchanged)

npm run demo:seed              # create/refresh the demo archive (the 12-item demo dataset); --reset to start over
npm run dev:demo               # demo archive, http://localhost:3001
npm run build && npm run start:demo   # or a production server on the demo archive
```

- The two never share a location: every database and media path is resolved in one place, and a configuration where the demo archive's database, its folder, or its media would equal, contain or sit inside the personal archive's (or the other way round) is refused in either mode.
- `demo:seed` refuses to run unless the demo archive is selected. It seeds the demo dataset (below), nothing from a personal archive. `/demo-data/` is git-ignored.
- The CLIs (`import:instagram`, `retrieve:media`, `enrich:ai`, …) follow the same selection; personal is the default. An explicit `--database <path>` still overrides it.
- Run one `next dev` per checkout at a time (they share `.next/`); to have both archives open, use `npm run build && npm run start:demo` beside `npm run dev`.
- Demo items never link to Instagram: their shortcodes are invented, so the app shows "Demo item" instead of an "open original" link (`linksToOriginals`, `src/config/data-source.ts`).

### The demo dataset

`src/demo/dataset/manifest.json` and its `media/` (about 5.4 MB): 12 items, two each for crafts, interiors, fashion, art, travel and internet brain. Among them: image-only posts, carousels (one of four slides), a Reel with its video kept, a frames-only Reel with its cover, captions with hashtags, an item without a caption, a DM you sent with your own note, and a DM a friend sent.

- **Identities are synthetic:** shortcodes start with `Demo`, creators, captions and notes are made up.
- **Media is CC0**, mostly from StockSnap and one Met Open Access painting, found through Openverse. The manifest records, per file, its sources (title, creator, license, landing page) and how it was made (unchanged, downscaled, a generated video, or a frame of one).
- **AI organizations are real and recorded:** one `enrich:ai` run against the demo archive (OpenRouter, `dots-studio/dots-3-note-preview:free`, 2026-10-21), stored in the manifest with their provider, model, prompt version and time. Seeding adds them as they are; it never calls an AI provider or the network.
- **Search cases** in the manifest (caption, hashtag, creator, DM note, AI description; also several words, word starts and queries that find nothing, with optional result limits and excluded items) are checked by `src/demo/demo-search.test.ts`, which also pins the original 12 items and 11 cases unchanged. Cases that depend on AI output are added only after that output is recorded; `src/demo/manifest.ts` validates the manifest (identifiers, sources, media files and types, frame limits, provenance, the 30 MB budget and per-file limits, AI wording).
- **Copying AI records in:** after an `enrich:ai` run against a demo archive, `npm run demo:capture-ai -- --database <that archive.sqlite>` reports which records it would copy into the manifest, and `--write` copies them. It opens only the database it is given, read-only. It refuses anything near the personal archive, and any database that holds non-demo items. It fills only items without a record, never replaces one, and keeps each record exactly as stored.

### A demo built from your own archive (local only)

Instead of the synthetic dataset, the demo archive can be filled with a hand-picked selection of your own items:

```bash
npm run demo:from-archive -- --reset   # reads demo-data/selection.json: { "shortcodes": [ … ] }
npm run dev:demo
```

- Items are copied exactly as your archive holds them (source records, metadata, retrieved media, Reel frames and covers, AI organizations, reviews). Your personal archive is only read. No network, no AI calls.
- **Names from your DMs are replaced:** thread titles become "Chat 1", senders become "Friend 1" or "You", and chat text and reactions are dropped from the raw export entries.
- Creators' usernames, captions and media are real, so this demo is for showing on your machine. It lives in the git-ignored `demo-data/`; never commit it or the selection file.
- `npm run demo:seed -- --reset` switches back to the synthetic dataset.

### Editing and resetting the demo

Editing works in the demo as in the personal archive: a review is saved to the demo database only. Re-seeding keeps reviews and adds nothing twice. To start over:

1. Stop the demo server (`dev:demo` / `start:demo`): it keeps the demo database open.
2. `npm run demo:seed -- --reset` — deletes only the demo database and media, then seeds again.
3. Start the demo server again.

## Hosted database (Postgres)

With `DATABASE_URL` set, the app and its accounts use Postgres instead of the SQLite file; the schema is created on first use. To move an existing archive there (once, into an empty database):

```bash
DATABASE_URL=postgres://… npm run db:copy-to-postgres
```

The command-line tools (import, media retrieval, AI enrichment, Reel frames, media copy) follow the same rule; `--database <file>` picks a SQLite file instead.

`npm test` runs the database tests on SQLite and again on Postgres (an in-process Postgres; nothing to install). See `docs/persistence.md`.

## Media in the cloud (Cloudflare R2)

Media is stored in the local folder (`MEDIA_STORAGE_DIR`) unless `MEDIA_STORAGE=r2` and the `R2_*` settings are set (see `.env.example`). Then everything that stores or reads media uses the R2 bucket, and the app sends browsers to short-lived signed links instead of serving the files itself. To move an existing archive, copy its media up first (safe to repeat; nothing in the bucket is overwritten):

```bash
npm run media:copy-to-cloud              # how much would be copied
npm run media:copy-to-cloud -- --apply   # copy it
```

## Importing an Instagram export

Request a JSON-format "Download your information" export from Instagram and unzip it somewhere **outside this project**. Then run:

```bash
npm run import:instagram -- /path/to/instagram-export
npm run import:instagram -- /path/to/instagram-export --owner-sender-name "Your Other Account"
```

- **What it reads:** Liked, Saved and every Messages thread. Other files are ignored. No media is downloaded and no AI is called.
- **Scope:** Main archive scope: Saved + Messages. Likes are preserved as imported source data but are not included in the main archive. Liked-only items are imported and kept, but the archive UI and AI enrichment leave them out.
- **Where it writes:** the database at `DATABASE_PATH` (from `.env.local`); `--database <path>` overrides it.
- **All or nothing:** the whole export is written in one transaction, so a failed import writes nothing.
- **Safe to re-run:** posts and source records are never duplicated. A later export only adds information.
- **Options:**
  - `--owner-sender-name`: marks DMs from your other accounts as sent by you.
  - `--owner-id`: defaults to `local`. Keep it the same across imports.
  - `--help` lists every option.

## Retrieving media

After importing, fetch media in small batches (start with about 20):

```bash
npm run retrieve:media -- --limit 20
```

It is resumable and stops on a rate limit. See `docs/media-retrieval.md` ("Running a retrieval batch").

## AI enrichment (experimental)

```bash
npm run enrich:ai -- --limit 10
```

This suggests a type, category, tags, summary and uses for each item. It runs only on small, explicit batches and needs `GEMINI_API_KEY` in `.env.local` (or `AI_PROVIDER=openrouter` with `OPENROUTER_API_KEY`). See `docs/ai-enrichment.md`.

Requires Node.js 22.13 or later (built-in `node:sqlite`); `npm test` needs 22.18 or later (native TypeScript).
