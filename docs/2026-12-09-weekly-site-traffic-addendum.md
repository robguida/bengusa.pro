# Addendum to the weekly visits-page to-do note (2026-12-09)

**What this is:** extra requirements for the weekly refresh of the private bengusa.pro visits page. They arrived after the to-do note was written.
**Why it matters to Rob:** two of them are safety fixes to the step that copies the server's report. They must be in before the first automatic Monday run.
**How he'll know it's done:** the ticket for this work lists every point below as built and tested.

Read with: `docs/2026-12-09-session-handoff-weekly-site-traffic.md` (the to-do note).
Source: a message from the portfolio (AgentTeam) session to this project, 2026-12-09. Tag: REPORTED. Nobody in this project has opened the security ruling yet.

⚠ **Point 4.b below overrides the to-do note's item 1 wording on the server-fingerprint file** ("re-make it if missing, never block"). When this addendum is folded in, mark that line in the note: `⚠ PARTLY SUPERSEDED 2026-12-09 by docs/2026-12-09-weekly-site-traffic-addendum.md (security review): the re-make is allowed only when the result matches the pinned fingerprint`.

⚠ **Point 5 below cancels the to-do note's 13-month prune** (its build item 5, contract step 3 and the prune check in "Testing step 2"). When this addendum is folded in, mark each of those lines in the note: `⚠ PARTLY SUPERSEDED 2026-12-09 by docs/2026-12-09-weekly-site-traffic-addendum.md (portfolio session): no prune; every day is kept`.

## Rob's words, as relayed by the portfolio session
- "AIR #1: Yes", answering: "Send the to-do notes to the three site teams? Yes = I send each site's window its note; each team gives you a time estimate before building."
- That is his go to hand the work over and get an estimate. It is NOT his OK of the estimate and NOT a go to build. That comes from him in a bengusa.pro session.

## The added points
1. The page-row script writes browsers and operating systems as family plus at most a major version, never a dotted version. Rows that become equal are merged.
2. The manifest carries `"built": "<today>"`. Plain file names only. No e-mail address and no `://` text in any file that goes to the page.
3. The weekly runner starts this project's scripts with a minimal environment and PATH. A "not found" error on the first live run means one named addition to the runner's keep-list, reported back to the portfolio session. Do not work around it.
4. bengusa.pro only, both required before the first live run:
   - a. The pull exits 1 with a plain error line when the key is missing. Today it exits 0, which reads as success.
   - b. The server-fingerprint (known-hosts) file is re-made only when it is missing AND the result matches the pinned fingerprint. Otherwise stop for this site. Never a blind re-make. `StrictHostKeyChecking` stays `yes`. Full ruling, points a to f: `C:\Users\robgu\Documents\Projects\AgentTeam\memory\stanley\at17_light_check_2026-12-09.md` (read-only for this project).

5. **No row prune** (second message from the portfolio session, 2026-12-09, after its third check round; REPORTED). Page rows and the history file keep every day. Reason given: the legal ruling of 2026-10-28, condition 4, puts no 13-month cap on totals. `history.pruned` in the manifest may be 0 or left out. Do not build or test a prune.

## Runner contract, frozen (same message; REPORTED)
- The runner puts `--` before the script path. The arguments after it, including `--today <date>`, reach the script unchanged.
- Script names must match `^[A-Za-z0-9_][A-Za-z0-9._/-]*$`.
- One script per command, with no fixed extra argument. Anything the pull needs fixed goes inside the script or a small wrapper.
- The runner accepts whatever files the manifest lists. There is no fixed set of five, so `apps.json` and `languages.json` are fine.
- Points 4.a and 4.b stay with this project and are required before the first live run.

## Timing
- First Monday run: 2026-12-14.
- The saved reports are safe. Unsaved days start dropping off the server about 2026-12-23.
- The 2026-12-09 rescue report (11-26 to 12-09) in `analytics\reports\` must be kept.

## What the portfolio session wants back
1. The ticket created for this work.
2. The estimate given to Rob.
3. Later, "built", with the script path and how the runner should call it.

## Note for whoever picks this up
- The to-do note was committed on the `BUWEB-132-plausible-analytics` branch (a46c675), not on `develop`. A new branch cut from `develop` will not show it until that branch is merged. This addendum file is not committed yet.
- Rob also asked (2026-12-09) about showing the two apps on the page (`/ourusdebt`, `/languagebasics`, and Language Basics by language). It touches the same script, so it is cheapest priced together. He has not said yes.
  ⚠ PARTLY SUPERSEDED 2026-12-09 by docs/2026-12-09-weekly-site-traffic-addendum.md (Claude): "He has not said yes". Rob said yes later that day, and it is built: the extractor gives `apps` and `languages` (BUWEB-77, merged to develop), and both are on the page. The weekly script only has to write them out as `apps.json` and `languages.json`.
