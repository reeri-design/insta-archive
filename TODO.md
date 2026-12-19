# To-do

Open work for Insta Archive, gathered from past sessions. Tick items off as they land; add new ones under the right heading.

## Next: get it online (the shortest path)

Two milestones. Each step says who does it: **you** (an account or a click only you can make) or **code** (work in this repo).

**Milestone 1: open my own archive on another device (phone, another laptop)**
- [x] **code** 2026-12-19: today's work committed (`ac20ad4`; setup and welcome kept out). Pages no longer touch the database while the site is built.
- [x] **you** 2026-12-19: pushed to GitHub (`reeri-design/insta-archive`, up to `585b655`).
- [x] **code** 2026-12-19: "show the sign-in link on the page" only works for requests from your own computer, and never on Vercel.
- [x] **you** 2026-12-19: Neon database created (Singapore, pooled connection) and your archive copied in (63,248 rows, 15 s).
- [x] **you** 2026-12-19: R2 bucket `insta-archive` and API token created; media copy started.
- [ ] **code** After deploying, measure the home page and search on Vercel. From your Mac over home internet they're slow (home page 39 s, search about 5 s: 84 ms per round trip and about 1 MB/s). If still slow next to the database: load cards without the raw export records (about half the data), and page the home canvas.
- [x] **code** 2026-12-19: with R2, pages carry signed links straight to the files, so pictures and videos load from R2 without a trip through the website per file (that trip made some tiles stay empty on Vercel). Links last 12 hours.
- [ ] **code** Reels whose video is kept show a video frame on their tile, which means downloading the start of the video: the slowest tiles. Store a small still (poster) per Reel and show that instead.
- [ ] **you + code** Your Mac and Neon now hold separate copies. Keep using the SQLite file locally until launch, then re-copy into an emptied Neon database right before deploying (needs a `--replace` option on the copy command).
- [x] **you + code** 2026-12-19: archive copied up: database into Neon, all 10,653 media files (7.7 GB) into R2 (49 network hiccups on the first pass, retried). Signed links serve files, video byte ranges included.
- [x] **you** 2026-12-19: Resend account and sending key set up (test sender `onboarding@resend.dev`). Replace the key once (it was shown in a session log).
- [ ] **you** Optional: the Google sign-in client, once the website has its address.
- [ ] **you + code** Create a Vercel project from the GitHub repo, add the settings (`DATABASE_URL`, `R2_*`, `MEDIA_STORAGE=r2`, `ADMIN_EMAIL`, `APP_URL`, Google keys), deploy, and check it works on your phone.

**Milestone 2: a friend creates their own archive**
- [ ] **code** Importing on the hosted site: hosting caps uploads at about 4.5 MB per request, and DM export files are often bigger. Read the export in the browser and send it in pieces, and batch the import (it checks posts one at a time today).
- [ ] **code** Fetching media and writing AI descriptions for them. Hosted functions stop after a few minutes, so the in-app jobs won't run there. Stop-gap for a few friends: run `npm run retrieve:media` and `npm run enrich:ai` from your Mac against the hosted database and R2 (they already support it). Lasting answer: a small always-on worker (it needs ffmpeg for Reels).
- [ ] **code** Before inviting anyone: a short privacy note, "download my data" and "delete my account".
- [ ] **code** Finish and commit the setup page (it's the friend's front door) and decide how AI is paid for in the beta (your key with a per-person cap).
- [ ] **you** Make an invite on your Account page and send it.

## Setup page (`/setup`)

Built on 2026-11-20 but not committed; it needs more work before it is.

- [ ] Rework the setup flow (details to come).
- [ ] Test saving an AI key and running AI descriptions from the page. Both write to the real `.env.local` and call the provider, so they have never been run in the app.
- [ ] Trying setup as a new user against a throwaway archive (`DATABASE_PATH=./tmp-setup/...`) still saves the key to the real `.env.local`. Keep test runs away from it.

## Welcome page (`/welcome`)

Built on 2026-12-02/03 but not committed, and nothing in the app links to it yet.

- [ ] Polish the page (details to come), then decide where it is linked from.
- [ ] Starter images for brand-new users: `public/welcome-starter/` is empty, so a new user's ring has no images. Pick the final 14 openly licensed (CC0) images, then download them with a manifest recording each one's source and licence.
- [ ] The automatic image choice still lets text screenshots and posters through. Tighten it so archives without a hand-picked list (`data/welcome-picks.json`) still get a good ring.
- [ ] Give the demo archive its own hand-picked list.

## Open the app without a terminal

- [ ] Build the Dock app: a small macOS launch file that starts the server at login and restarts it if it crashes; an app manifest and icon so Safari's "Add to Dock" makes it a proper window; one script that rebuilds and restarts after code changes. No new libraries.

## Search

- [ ] Commit the 31-case real-archive search suite as an expectations file (per query: expected items and minimum ranks), so it can be re-run before and after search changes. It only exists in notes today.
- [ ] Add a test for newest-first ordering when results tie (case 13 has no committed test).
- [ ] Fix the remaining failures, all from posts with no AI description: 1 of 10 ranking checks (embroidery, `DdI4yqCMowp`) and 4 of 5 future cases.
- [ ] Improve coverage: only about 2,350 of 5,150 posts have AI labels, and about 1,360 had no media fetched (as of 2026-11-20). Posts without an AI description can only be found by caption or creator. Run the media and AI steps to close the gap.

## Onboarding pieces not built yet

From the 2026-11-20 assessment of what a new user has to do.

- [ ] A "needs review" queue, to find AI suggestions not yet checked.
- [ ] Keeping the archive current: a reminder such as "last import 3 months ago", and a summary of what is new after a re-import.
- [ ] Before AI descriptions run: an estimate of cost and time, and a clear note that AI is optional and never overwrites the user's own notes.
- [ ] A one-time install or setup script.
- [ ] Background jobs run inside the web server, so they stop when it stops. They continue where they left off, but say so in the app (or move them out of the server).

## Make it usable by other people (hosted, no terminal, media in the cloud)

A hosted web app: people sign up in the browser and their archive, media and AI run on our servers. Ordered roughly by when they're needed.

**Decided 2026-12-19: a serverless split.** Web app on Vercel, hosted Postgres (for example Neon), media on Cloudflare R2, and a separate always-on worker for media fetching, AI and ffmpeg.

**Decide first**
- [x] Test whether Instagram lets a cloud server fetch saved posts. **2026-12-19: yes, at the app's pace.** From a GitHub Actions server (Azure), 30 posts fetched with the app's method (embed page, no login, 2 s apart) gave byte-identical results to this Mac: 29 fetched (10 photos, 10 carousels, 7 Reel videos up to 12.9 MB, 2 Reel covers) and the same 1 removed post. Probe repo: `reeri-design/insta-fetch-probe` (private).
- [x] Find the cloud rate limit. **2026-12-19: not reached.** 200 posts, 0.5 s apart (400 requests, 560 MB, about 5 minutes) from another Azure address: 196 fetched (91 Reel videos, 55 Reel covers, 39 carousel slides, 11 photos), no refusals or login walls. The 4 failures were removed posts, confirmed removed from this Mac too.
- [ ] Find the real ceiling before launch: sustained load over hours (thousands of posts) and several users at once. Build fetching so it backs off on HTTP 429 per server address (the app already stops a batch on 429) and can spread over more addresses if needed.
- [x] Who pays for AI descriptions. **Decided 2026-12-19: both.** By default the app pays, with a per-person monthly cap (start on a free or cheap model). Anyone can paste their own key in settings to go past the cap; their key is used only for their archive, stored encrypted.
- [x] Who it's for. **Decided 2026-12-19: invite-only first, then an open call on social media to try it.**
- [ ] Before the invite-only beta: a short privacy note, "download my data" and "delete my account". Invites (or an allow-list) at sign-up.
- [ ] Before the social media call: proper terms and privacy policy, a real look at storing other creators' posts and Instagram's terms on fetching, users' DMs (friends' names and messages), sign-up limits and abuse protection, and cost limits that hold up when many strangers arrive at once.
- [x] Reel storage. **Decided 2026-12-19: each person chooses.** Media lives in the cloud, so Reels play on any device either way. In settings: "Keep Reel videos" (plays in the app, uses more space) or "Save space" (frames and cover only, for Reels over a size the person picks). Possibly also per Reel: keep this one's video.
- [ ] Costs: one heavy archive today is about 7.4 GB of media (mostly Reel videos) and 52 MB of data. Set the per-person storage cap and what happens at the cap (switch new Reels to frames, or ask), plus bandwidth and AI limits.

**Accounts**
- [x] 2026-12-19: invite-only sign-in by email link, with sessions; every page, action and route uses the signed-in person's id instead of the fixed `"local"`. The admin (`ADMIN_EMAIL`) takes `"local"`, so the existing archive is theirs. Tests cover one person trying to reach another's items.
- [x] 2026-12-19: "Continue with Google" beside email links, same invite rules. Needs `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` from a Google Cloud OAuth client before it shows (not yet created, so not tried against Google itself).
- [ ] Create the Google OAuth client (Google Cloud Console → APIs & Services → Credentials → OAuth client ID → Web application; redirect URI `http://localhost:3000/sign-in/google/callback`, plus the hosted address later) and try it.
- [x] 2026-12-19: sign-in is an email and password, or Google, with "Forgot password?" (a one-time reset link: shown on the page on your Mac, emailed through Resend anywhere else). Passwords are salted scrypt hashes; 10 wrong tries in 15 minutes make that email wait. The admin sets their first password with "Forgot password?". Not yet emailed for real: needs your Resend account.
- [ ] Create a Resend account and API key; verify a sending domain (or use the test sender `onboarding@resend.dev`, which only reaches your own address) and try a real reset email.
- [ ] Slow down password guessing per device too (today only per email), once hosted.
- [ ] "Download my data" and "delete my account" (needed before the invite beta).
- [ ] Per-person AI keys: the key in `.env.local` is shared by every account on the server, so only the admin can change it on `/setup` for now.
- [ ] Per-person settings that are files today: `data/welcome-picks.json` (the welcome ring's hand-picked list) applies to everyone.
- [ ] Clean up expired sign-in links and sessions now and then (they're only ignored today).

**Data and media in the cloud**
- [x] 2026-12-19: Postgres as a second `ArchiveRepository` and `AccountRepository` (`DATABASE_URL`), with the schema, search (stored search text in both databases, identical results) and `npm run db:copy-to-postgres`. `npm test` runs the shared database tests on Postgres too (PGlite). Checked on a copy of the real archive: 9,761 items, 25 searches, the AI and media queues all identical to SQLite. Not yet tried against a hosted Postgres.
- [x] 2026-12-19: Next.js updated 16.3.8 → 16.5.3, fixing the critical advisories (remote code execution in image optimization and `use cache`, server-action denial of service, cache leaks). Lint, typecheck, all tests and the build pass. Still open from `npm audit`: `cross-spawn` (critical, Windows-only, from dev tooling), `ws` and `zod` (high); check where they come from and update.
- [x] 2026-12-19: batched reads. The home page, search, Shuffle and the welcome ring load many items in a few queries (`getArchiveItemAggregates`, `getMediaRetrievalRequests`). On a real-archive copy in Postgres: 5,150 cards in 0.5 s instead of 9.2 s, identical results. SQLite keeps loading one at a time (about 5 s for the whole home page, as before).
- [ ] The Instagram import still checks each item one at a time; on a hosted database a first import of thousands of posts will be slow. Batch it before the setup page imports into Postgres.
- [ ] Create the hosted Postgres (for example Neon), set `DATABASE_URL`, run `npm run db:copy-to-postgres`, and try the app against it.
- [x] 2026-12-19: the CLIs (import, retrieve media, AI descriptions, Reel frames, media copy) use Postgres when `DATABASE_URL` is set, like the app; `--database <file>` still picks a SQLite file. Their Postgres path hasn't run against a real server yet.
- [x] 2026-12-19: Cloudflare R2 as a `MediaStorage` (`MEDIA_STORAGE=r2`, no SDK; request signing checked against Amazon's published examples). With R2 on, media is served through short-lived signed links, so the app never passes the bytes through itself. `npm run media:copy-to-cloud` copies the local media up (10,653 files, 6.2 GB today). Not yet tried against a real bucket.
- [ ] Create the R2 bucket and API token (Cloudflare account), add the `R2_*` settings, run `npm run media:copy-to-cloud -- --apply`, then switch to `MEDIA_STORAGE=r2` and check the app.
- [x] 2026-12-19: the tools to move the existing archive are built (`db:copy-to-postgres`, `media:copy-to-cloud`). Running them waits on the hosted database and bucket (see "Next: get it online").

**Work that runs in the background**
- [ ] Move media fetching and AI descriptions out of the web server into a worker with a job queue, so they keep running when no one has the page open and survive restarts. Today they run inside the web server process.
- [ ] The worker needs ffmpeg for Reel frames, so it runs as a container, not serverless functions.
- [ ] Fair use between users: per-user queues, so one big archive doesn't hold up everyone else's.

**Setup without a terminal**
- [ ] Make `/setup` the main path for new users: upload the export, then media and AI progress, all in the browser. Hosting platforms cap request sizes, so uploads go straight to storage or are read in the browser (today's folder picker already sends only the JSON files).
- [ ] AI keys stored per user, encrypted, never written to `.env.local` (setup writes there today).
- [ ] Clear instructions for requesting the Instagram export, since that step can't be automated.

**Running it**
- [ ] Hosting and deployment: web app, worker, database and storage. Secrets in the host's settings, not files.
- [ ] Backups, error tracking, basic monitoring, and abuse limits (sign-ups, uploads, request rates).
- [ ] A demo for visitors who haven't imported anything, built only from openly licensed images (never real users' posts).
- [ ] Update `CLAUDE.md` and the docs: the app stops being single-user and local-only. Started 2026-12-19 (storage and persistence lines, `docs/persistence.md`, README sections for accounts, Postgres and R2); the product-context section still describes a single-user tool.

## Later (design direction, don't start yet)

See `docs/design-direction.md`.

- Cleanup mode with Keep and Forget.
- Following related posts from one to the next ("rabbit hole"), the Cosmos-style exploration layer.
- More sources, such as Pinterest, and Likes as an optional source.

## Done

- [x] 2026-12-19: search says when no result has every word ("air fryer"), committed `81f84d0`.
- [x] 2026-12-19: `dev`, `start`, `dev:demo` and `start:demo` listen on `127.0.0.1` only.
- [x] 2026-12-19: removed the shelved 96-item demo plan (`docs/demo-dataset-plan.md`).
- [x] 2026-12-19: the 8 Turbopack build warnings from `src/config/data-source.ts` are gone.
- [x] 2026-12-19: on small archives the canvas keeps copies of a post far apart (the 36-item demo: about 6 tiles instead of 2).
- [x] 2026-12-19: the home page (first load and Shuffle) shows only posts with media; text posts and posts whose media isn't stored yet are still found through search.
