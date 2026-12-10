# Session handoff — bengusa.pro: weekly refresh of the private visits page (2026-12-09)

**What this is:** the private bengusa.pro visits page will refresh itself once a week. The weekly run lives in the portfolio session; this project only has to provide one script that turns a pull into page-ready totals, and move two things out of the scratch folder.
**Why it matters to Rob:** the server keeps only 14 days of logs. The page was last refreshed 2026-11-19, and 2026-11-20 to 11-25 are already gone for good.
**How he'll know it's done:** the dry run below passes here, and on the first weekly run the page shows the new weeks with no old days missing.

Written in the portfolio session. No bengusa.pro session was open. Portfolio ticket: AT-17. Tags: VERIFIED = opened or listed on disk 2026-12-09 · REPORTED = from a record, not checked.

## Rob's words (verbatim)
- Request: *"Make it a weekly update to the artifacts to run the site traffic for robguida.com, bengusa.pro, travelthebackroads.com"*
- Go, 2026-12-09: *"go AT-17"*
- Run day Monday. Rob, 2026-12-09: *"Make in Monday morning, so when I come into work I can see how well we did the previous week."* (Corrected 2026-12-09: this line first said Friday, the default the coordinator offered.)
- Standing rule from this project, 2026-11-18 (REPORTED from the project's session notes): the pull must never be blocked over the server-fingerprint file. Rob: *"So, YES, Trust the server."* A missing file is re-made and the pull carries on. Keep that behaviour when the file moves.
  ⚠ PARTLY SUPERSEDED 2026-12-09 by docs/2026-12-09-weekly-site-traffic-addendum.md (security review): the re-make is allowed only when the result matches the pinned fingerprint

## What already exists (do not rebuild)
- Pull: `scripts\analytics\pull-report.mjs` (VERIFIED). It copies the report the server builds itself once a day (06:15 UTC). The weekly run calls it unchanged after step 1 below.
- Extract: `scripts\analytics\extract-dashboard-data.mjs` (VERIFIED).
- Reports on disk, gitignored: `analytics\reports\bengusa-<date>.html` for 11-13, 11-14, 11-18, 11-19 and the rescue pull of **2026-12-09** (covers 11-26 to 12-09) (VERIFIED by listing).

## What this session builds
1. **Move the server-fingerprint file into the project.** Today the pull reads it from a scratch folder (`C:\Users\robgu\Downloads\scratch\bengusa-kh\`), which can be emptied any day. Move it to `analytics\ssh\known_hosts` (inside the gitignored `analytics\` folder) and point the pull at the new place. Do not print or copy its contents anywhere else. Keep the "re-make it if missing, never block" behaviour (Rob, 11-18 above); today that re-make is a manual step, so build it into the pull or a small helper beside it, so the weekly run never stops on it. This move is part of the approved AT-17 estimate. Until it is done, the weekly bengusa.pro pull depends on that scratch file still being there.
   ⚠ PARTLY SUPERSEDED 2026-12-09 by docs/2026-12-09-weekly-site-traffic-addendum.md (security review): the re-make is allowed only when the result matches the pinned fingerprint
2. **Fix the extractor's default output path.** It points at a scratch folder that no longer exists (`Downloads\scratch\bengusa-visits-2026-11-13\...`). Make the default `analytics\data\` in this project (gitignored).
3. **New script: `scripts\analytics\build-page-rows.mjs`** (Node built-ins only, like the rest of `scripts\`). Contract below.
4. **Change: the page now keeps old days.** Until now each refresh replaced the page's days with the latest 14 (an 11-18 working note said not to merge old days). With a weekly job the point is to stop losing days, so `days` now keeps old days like the other two sites. The other parts (pages, browsers, os, totals) stay window totals for the latest pull.
5. **The 13-month prune.** Once visit data is kept, keep at most 13 months (the same legal condition the other two sites follow). The script prunes its history file and the days it sends.
   ⚠ PARTLY SUPERSEDED 2026-12-09 by docs/2026-12-09-weekly-site-traffic-addendum.md (portfolio session): no prune; every day is kept
6. **Tests** for the new script and the prune.

## Contract the weekly run expects (same shape for all three sites)
- Command, run from the project folder: `node scripts\analytics\build-page-rows.mjs --today YYYY-MM-DD` (with the project's Node 24).
- Options: `--reports <dir>` (default `analytics\reports`) · `--history <file>` (default `analytics\state\page-history.json`) · `--out <dir>` (default `analytics\upload`) · `--seed <file or folder>` (repeatable) · `--rebuild-history` · `--dry-run`.
- What it does:
  1. Takes the newest report in `--reports` (by the date in the file name), and runs the extract on it.
  2. Merges the per-day rows into the history file: a newer report wins on an overlapping day; a blank (null) never overwrites a number; old days are never dropped (except by the prune).
  3. Prunes day rows older than 13 months before `--today`.
     ⚠ PARTLY SUPERSEDED 2026-12-09 by docs/2026-12-09-weekly-site-traffic-addendum.md (portfolio session): no prune; every day is kept
  4. Writes one file per page dataset into `--out`, named `<dataset id>.json`, each a plain JSON list of rows, in the row shapes the page reads today: `days` `{day, visitors, requests}` · `pages` `{page, views}` (no junk row) · `browsers` and `os` `{name, visitors}` · `totals` one row `{requests, notFound, notFoundOtherAddresses, rejectedPosts, otherRequests}` (REPORTED from the project's session notes; check against the extractor).
  5. Writes `--out\manifest.json`:
     `{"site":"bengusa.pro","built":"YYYY-MM-DD","report":"<report file base name>","window":{"from":"","to":""},"datasets":[{"id":"days","file":"days.json","rows":0}],"failedDatasets":[],"history":{"first":"","last":"","days":0,"pruned":0},"warnings":[]}`
- `--rebuild-history`: builds the history from every report on disk (oldest first, newest wins) plus any `--seed`. Run it once here, before the first weekly run. It must include the 2026-12-09 rescue report. The weekly run itself never passes it.
- If the history file does not exist and `--rebuild-history` is not given: exit 1, "history not seeded".
- One part failing does not stop the others: build every dataset it can and list the failed one in `failedDatasets`.
- Writes are safe: write to a temp file, then rename; keep one `.bak` of the history file.
- Exit codes: 0 built · 1 failed (nothing in `--out` changed, history unchanged).
- **Totals only.** No addresses of any kind (the logs show a delivery-network address; it must never reach a file), no browser strings, no full referrer links, no server address. The weekly run refuses an upload folder with address-like text in it.
- Output folders (`analytics\upload\`, `analytics\state\`, `analytics\ssh\`) are inside the gitignored `analytics\` folder. Never in `src\`.

## Testing step 2 (must pass before the first weekly run)
Dry run against a small fake report (a hand-made file in the report's shape, or one made from a few fake log lines), with a small fake history and `--dry-run --out` pointing at a sandbox folder. No server contact. Check: overlap (new wins), a gap day, a null day, the 13-month prune, the rescue days included, and a failed part listed in `failedDatasets`. Then run `--rebuild-history` for real once and confirm `history.first` is 2026-11-06 or earlier (what the page shows today) and `history.last` is 2026-12-09.
⚠ PARTLY SUPERSEDED 2026-12-09 by docs/2026-12-09-weekly-site-traffic-addendum.md (portfolio session): no prune; every day is kept

## Gates (this project's own rules)
Tools in `scripts\` only, nothing in `src\` changes, so no deploy and no site review. Usual test gate + code review for the new script, and the pre-push scan before any push to GitHub. The scan checks that the fingerprint file and every `analytics\` file stay out of the commit.

## Deadline in plain words
The oldest saved day is 2026-12-09. The server keeps 14 days, so the first weekly pull must happen by about **2026-12-23** or days start dropping again. The weekly run saves the logs even if this script is not ready yet, but the page will not refresh until it is.

## Not in this note
The weekly trigger, the run order and the page write are built in the portfolio session. robguida.com and travelthebackroads.com get their own notes.
