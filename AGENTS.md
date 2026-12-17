# VinylFlow — Agent Instructions

This file is the single source of truth for agent conventions and project context in this
repository. `CLAUDE.md` imports it. Add or change conventions here, never in a tool-specific
file, so that Claude Code, Codex, and other agents read the same instructions.

## Working in This Repository

- Before reviewing or changing an implementation, inspect `git status` and the relevant diff
  at the repository root.
- Preserve all pre-existing work. Never discard, overwrite, reformat, or fold unrelated dirty
  files into the requested change merely to simplify the diff.
- Prefer editing existing files and following established patterns. Do not add features,
  abstractions, dependencies, or error handling beyond what the task requires.
- Use readable, descriptive variable names. Short loop indices and local mathematical variables
  are fine; names for state, data, and helpers should say what they hold or do.
- Keep implementations straightforward. Share repeated logic through existing helpers or a
  focused utility; avoid speculative abstraction layers.
- Give repeated or meaningful limits, preset values, and protocol strings named constants in
  the appropriate module. Keep backend and frontend contracts consistent.
- Keep audio processing memory bounded: full-album recordings can be about 1.5 GB. Prefer
  chunked decoding and the existing envelope/cache machinery over loading entire recordings.

## Plans and Reviews

- For planned work, treat the applicable document in `docs/plans/` and its settled decisions as
  the implementation contract. These plans are local and git-ignored; do not force-add them.
- A checked box or implementation note is a claim to verify, not evidence of completion.
  Trace requirements to implementation and meaningful tests before updating completion notes.
- When reviewing another agent's work, check the plan's requirements, invariants, and known
  traps as well as the diff. Do not rewrite acceptance criteria to make existing code pass.
- Make implementation briefs self-contained: name the files, required behavior, invariants,
  mistakes to avoid, test cases, and exact offline verification commands.
- If work is delegated, pass on these instructions, the applicable plan, the no-Discogs rule,
  the Git boundary, and the verification commands. Review the result against the plan and
  verify it before reporting completion.
- Choose audio thresholds and filter parameters by measurement where practical. Keep a
  focused synthetic regression test and report the measured trade-offs.

## Git Boundary

- No commits or pushes unless the user asks. Merging belongs to the user unless explicitly
  requested. A statement that work is branched, committed, or clean is status, not permission.
- Never commit to `main`; it is the upstream mirror. New feature work starts on a feature
  branch from `discogs-first-flow`. Preserve an existing in-progress branch and its work.
- Stage only your own changes, by path. Never use `git add -A`, `git add .`, or `git commit -a`.
  Leave files with pre-existing uncommitted edits unstaged and report that boundary.
- Never rewrite history you did not create in the current task: no reset, rebase, amend,
  force operation on pre-existing commits, or branch deletion.
- Read-only Git inspection is allowed. Before committing code, use the verification recipe
  in `.claude/skills/verify/SKILL.md`; documentation-only edits do not need the code suites.

## Testing and Verification Expectations

- For behavior changes, add focused coverage at the affected layer: pytest for backend/audio
  logic and Node tests under `tests/frontend/` for frontend logic.
- For bug fixes and changes to existing behavior, write the regression test first and confirm
  it fails for the expected reason before implementing the fix. Cover relevant error and edge
  cases, not just the happy path.
- Do not weaken a test to make a change pass. If a requirement changed, explain why the test
  must change. Mechanical refactors should keep existing tests green unchanged.
- Documentation, copy, and layout-only changes do not need new automated tests. Verify the
  affected content or layout directly; explain any verification limitations in the final report.
- Run the relevant focused tests before reporting completion. Follow the offline commands in
  [Testing](#testing); never substitute a live Discogs call or the user's running container.
- Report what was verified and what could not be verified, with the reason. Passing frontend
  logic tests does not establish that a visual layout works in the app.

## Comments and Readability

- Document public helpers and non-obvious contracts with concise Python docstrings or JavaScript
  comments as appropriate. Explain intent, constraints, or surprising behavior, not obvious code.
- Comment subtle state transitions, async/browser-event handling, security/path boundaries,
  cache invalidation, persistence behavior, and framework or platform workarounds.
- Explain unusual test fakes and mocks so future changes preserve the reason they exist.

## Design and Accessibility

- Minimize clicks for common tasks. Prefer direct navigation and inline controls; use
  progressive disclosure for secondary features.
- Design for desktop windows and smaller browser viewports. Use responsive Tailwind layouts
  and avoid fixed widths that overflow on small screens.
- Meet WCAG 2.1 AA contrast requirements: at least 4.5:1 for normal text and 3:1 for large text
  and meaningful UI graphics. Check new color combinations with a contrast checker.
- Keep interactive controls distinguishable in default, hover, focus, and disabled states.
  Always provide a visible focus indicator.
- Never rely on color alone for meaning; pair it with labels, icons, or patterns. Use muted
  colors for decoration only when they would make meaningful text or controls hard to read.
- Preserve the existing interaction conventions: toasts and inline notices instead of
  `alert()`/`confirm()`, Undo for destructive actions, and Play/Pause toggles for playback.

---

## Project Purpose
Desktop app to digitize vinyl records: upload a WAV/AIFF recording of a vinyl side, detect track boundaries via silence analysis, search Discogs for metadata, and export split + tagged FLAC/MP3/AIFF files.

---

## Stack

| Layer | Technology |
|-------|-----------|
| Frontend | Alpine.js + Tailwind CSS + WaveSurfer.js (no build step; libraries vendored in `backend/static/vendor/`, no CDN) |
| Backend | FastAPI + uvicorn (Python) |
| Desktop shell | pywebview (WKWebView on macOS, WebView2 on Windows) |
| Audio processing | FFmpeg (via subprocess) + Mutagen (tagging) + Pillow (cover art) |
| Discogs API | `discogs-client` Python library |
| Bundling | PyInstaller (`VinylFlow.spec`) |
| CI/CD | GitHub Actions (`.github/workflows/`) |

---

## Directory Structure

```
vinylflow/
├── backend/
│   ├── api.py              # FastAPI app — all REST endpoints + WebSocket
│   ├── security.py         # Same-origin guard (Host allow-list + Origin check, ASGI middleware; no CORS)
│   ├── sessions/           # Session store/state + Pipeline (export job) + progress events
│   └── static/
│       ├── index.html      # Single-page UI (Alpine.js)
│       ├── app.js          # Main frontend logic (~3000 lines, one Alpine object)
│       └── fonts/          # Mirano Extended font family
├── tests/                  # pytest (backend) + frontend/ (Node logic tests, run.js)
│   └── e2e/browser/        # Optional real-browser checks: headless Firefox vs the offline backend (see its README)
├── rthooks/
│   └── rthook_vinylflow.py # PyInstaller runtime hook (runs before app code)
├── .github/workflows/
│   ├── windows-release.yml # Manual trigger — builds Windows .exe via PyInstaller
│   ├── privacy-guard.yml   # Scans commits for secrets
│   └── release-artifact-scan.yml
├── version.py              # __version__: bump in the release PR (release workflows check it against the tag)
├── update_check.py         # New-version check against GitHub's latest release (cached; banner in the UI)
├── scripts/                # check_release_version.py (tag vs version.py), build_ffmpeg.py (real ffmpeg for the Windows bundle), retag.py
├── config.py               # Config management (settings.json > .env > env vars)
├── audio_processor.py      # Envelope, export filter chain, loudness, ffmpeg wrappers
├── import_folder.py       # Pure import-folder path logic: listing, name resolution (no traversal/symlink escape), overlap check
├── track_matching.py       # Pure title normalisation + exact tracklist matching for borrowed lengths (no fuzzy matching)
├── track_boundaries.py     # Pure track-boundary math (gaps, envelope, best-match alignment, guided/snap, refine_cuts)
├── click_detection.py      # Click scan: residual (original - declicked) in ffmpeg, chunk planning, thresholds, cache
├── silence_analysis.py     # Hum detector (50/60 Hz + harmonics) + surface-noise profile, from the silent stretches only
├── metadata_handler.py     # Discogs fetch, cover art download, audio tagging
├── release_credits.py      # Pure Discogs artist names, join strings, credit roles (allowlist) and track ranges
├── album_description.py    # Wikipedia lead paragraph for the Comment tag, found via Wikidata by Discogs master/release id (cached)
├── desktop_launcher.py     # Entry point — sets up dirs/env vars, starts FastAPI, opens window
├── VinylFlow.spec          # PyInstaller spec (macOS .app + Windows .exe)
├── requirements.txt
└── README.md
```

---

## Architecture & Data Flow

```
User browser / pywebview window
        │ HTTP + WebSocket (localhost:8000)
        ▼
FastAPI (backend/api.py)
        │
   ┌────┴──────────────┬────────────────┬────────────────┐
   ▼                   ▼                ▼                ▼
audio_processor.py  metadata_handler.py  config.py    Discogs API
(ffmpeg subprocess) (Mutagen + Pillow)  (settings)   (discogs-client)
```

Every Discogs request (search, release fetches, the length-donor lookup, the `/api/status` and token checks) has a timeout: `metadata_handler.make_discogs_client` swaps discogs_client 2.3.0's private `_fetcher` for `TimeoutRequestsFetcher` (`DISCOGS_CONNECT_TIMEOUT_S` 10, `DISCOGS_READ_TIMEOUT_S` 30 per socket read; no `_fetcher` -> warning, no timeout; re-check on a library upgrade). The token is sent as an `Authorization: Discogs token=<token>` header (`DISCOGS_AUTHORIZATION_FORMAT`; surrounding whitespace stripped, none for a missing or blank token), never as `?token=`, so it cannot appear in a connection error's URL text, the logs or an API error detail (`requests` drops the header on a redirect to another host). A connection failure or timeout on a donor candidate ends the whole length-donor lookup at once (502, not cached); other per-candidate errors skip the candidate.

**User flow (Discogs-first):**
1. Import a WAV/AIFF from the import folder (in place, no copy) or upload it -> a background scan computes the energy envelope and the music span (lead-in/run-out trimmed); selecting the file auto-searches Discogs from the cleaned filename.
1c. Tracklist parsing (`DiscogsRelease._parse_tracklist`): Discogs `type_` / `sub_tracks` exist only in each track's raw `.data` (discogs_client's Track has no such attributes). Headings are skipped; an **index track** (a suite, e.g. "Feel The Benefit" over B4-B6) becomes one umbrella track at its first part's position ("B4a"/"B4.1" -> "B4"), lasting its own Discogs length or else the sum of its parts (unknown if any part lacks one); the parts stay on `DiscogsTrack.parts`. `_serialize_release` sends them as `parts`; the Release card's "Split into parts" / "Keep as one track" replaces the umbrella in `selectedRelease.tracks` by its parts (each keeps its `umbrella`; Undo toast, re-detects), and `_find_discogs_track` resolves a part position to "Work: Movement" with the umbrella's artist/credits plus a `WORK`/`TIT1` tag. The Release card checkbox "Prefix part titles with the work title" (default on, per workspace, `prefix_part_titles` in `ProcessRequest`/`OutputSpec`) controls that prefix in tags, file names and the UI labels (`partDisplayTitle`); off = bare part title, `WORK`/`TIT1` kept; sequential numbering counts the parts of a split work. Which works are split is **sent by the client**, never inferred from the job's positions: `ProcessRequest.split_works` / `OutputSpec.split_works` (the umbrella positions, from `splitWorksOf(selectedRelease)` in `buildExportRequest`, also in `exportSignature`; bounded by `MAX_SPLIT_WORKS` / `MAX_SPLIT_WORK_POSITION`). `_find_discogs_track` resolves a part position to the part (and `_release_positions` expands the umbrella) only for a listed umbrella, so a side exported alone still numbers after a split work on the other side, and a work whose parts have whole positions is the whole work unless split. A work is splittable (`DiscogsTrack.splittable`) only when every part has a lettered vinyl position (`A2`, `B4a`, `B4.a`, `B4.1`), the part positions are distinct and none is another track's position: `_serialize_track` always sends an umbrella's `parts` (a title source reads them, numeric movements included) with a `splittable` flag, the client gates every split path on it (`canSplit`; a client-built title-source umbrella has no flag and counts as splittable), and the server ignores a `split_works` entry for a work that is not splittable (the album-job conflict check too, when the release is cached). The "Use same release as <file>" shortcut carries that workspace's title source along with its release (`selectSameRelease`), since the release holds the borrowed movement tracks; the movements panel is offered for any release with a work (parts or umbrella), splittable or not. Picking a release that another recording's workspace holds split (same release id) applies the same splits (`withSplitsOfOtherRecordings`, derived like the release shortcuts), so the recording of the other side starts split (splits are applied when a release is picked: a split made on one recording after another picked the same release is not propagated, so a side exported alone, outside an album job, can number without it; album jobs take the union; a workspace with a title source is skipped, its umbrellas are borrowed movements). The sides are suggested from the split tracks, the other workspace's prefix choice comes along, and an info toast ("as on your other recording") whose Undo keeps every auto-split work whole in one edit and one re-detection (`mergeAllIndexTracks`, parts found by `isPartOf`) says so. An album job merges its members' `split_works` (the union, like custom tracks) and tags every member with it, so a recording whose side never contains the work still numbers after its parts; only a member that exports a split work's umbrella position without splitting it itself is refused (400).
1b. "Know the exact pressing?" in the search card takes a Discogs release link or number (`parseDiscogsRelease`: `2874426`, `r2874426`, `[r…]`, `discogs.com/[any prefix such as pt_BR/, sell/ or Artist-Title/]release/<id>`, `api.discogs.com/releases/<id>`; the whole input must be the link, ids are 1-10 digits and never 0, one wrapping `<>`/quotes/parentheses and trailing `.,;:!?` (and a trailing `)`) are stripped for links pasted from prose, text around a link or another host is refused; master links/`m…` get an explanation, not a fetch). The card's help line says the number is the one after `/release/`, not the catalog number; it shows for the first `RELEASE_ID_HELP_MAX_RECORDINGS` (5) recordings opened with the search card (ids in localStorage `vinylflow.releaseIdHelp.v1`, counted once each) and again whenever a lookup notice shows; hidden, it stays the input's `aria-describedby` text. A valid reference is selected via `GET /api/release/{id}` (`openReleaseById`), skipping search.
2. Pick a release; the app suggests which side(s) the recording covers (by length, else full album). Side chips and presets ("Full album", one per disc) change that scope.
3. Guided detection (`/api/analyze-guided`) places exactly as many tracks as the chosen sides have by **best-match alignment** (`guided_by_alignment`, see Detection internals): each Discogs length is matched to the music between two chosen gaps, so one wrong length no longer shifts later cuts, any unknown length simply costs nothing, and a fragmented side-flip gap is one anchor. Cuts are contiguous, a short pre-roll before the next song. Fallbacks, in order: the old gap/scale model (`boundaries_from_expected_durations`, all lengths known: leftover span split evenly into n-1 gaps, `MAX_GAP_S` = 8 s, else proportional scaling clamped 0.9-1.1; dropped when it leaves a track under `MIN_ALIGNED_TRACK_S`, as it clamps surplus cuts to the music's end), then count-based detection (Smart Rescan ladder; also when no length is known; `matched: false` when it can't reach the count). `durations` of another size is a 422; a length that is zero, negative or longer than the recording counts as unknown. "Snap to Discogs" re-runs it after hand edits; hand edits ask first (banner) and snapping is undoable. A guided reply with 0 tracks is a warning, not a success: no waveform is built, a failed Snap restores the hand edits (with a waveform), and a failed re-detection drops the old dashed markers. "Change release" is refused while detecting; `expected_tracks` is 1..`MAX_EXPECTED_TRACKS` (99, mirrored by `MAX_GUIDED_TRACKS` in app.js): above it `redetectForTargets` sends nothing, clears the old markers and warns (toast + notice; "Pick a disc or side" only when the release has several sides) and hides "Smart rescan for N tracks"; a guided reply started before a hand edit, Undo restore (`boundaryEditCount`), file or release change is discarded, never installed (same file and release: stale markers cleared and the ask-first banner shown when tracks exist; no toast), and Snap's "found nothing" restore is skipped after such an edit; the row controls that no counter covers (ignore, mapping, reverse, per-track declick, custom-track forms) are disabled and refuse while detecting; a refused pick (detecting or export-locked) still clears the pending card pick so the latest click wins.
3b. If the chosen sides lack lengths, the Release card (above the waveform, with Change release and the side picker) offers "Find lengths from other pressings" (`findLengthDonors`, `GET /api/release/{id}/length-donors`; refused while detecting or while this recording is export-locked). The backend walks the master's other versions (same major format and nearest year first, at most 12 release fetches, cache hits free, early stop once 3 donors that do not disagree (below) cover every missing length; the versions URL comes from the master's `resource_url`) and matches titles **exactly after normalisation** (`track_matching.py`: case, accents, punctuation, other-script letters kept, `&`/and, a leading "The" (not "The The"), feat. credits, remaster tags / bare year / album version / stereo / mono, Part/Pt./roman/spelled numbers, `#1`, "Dub Mix" = "Dub"; one-to-one, in order; a full-key pass before the neutral-stripped one; titles with the same identity key are paired k-th to k-th only when both lists repeat it equally often, the order-preserving remainder is refused on a crossing or on an opposite mono/stereo; a channel tag is only the exact word `mono` or `stereo`, alone or with `version`, read from the raw words; within one list a base title that appears exactly twice, once tagged and once untagged, gives the untagged entry the implied opposite channel (`_effective_channels`), and entries whose explicit or implied channels differ never pair, in either pass: target `[Song (Mono), Song]` against donor `[Song 3:00, Song (Stereo) 3:30]` gives Mono the 3:00; more crowded titles imply nothing). There is no fuzzy matching on purpose: it paired "Song" with "Song (Extended Mix)" and "Part One" with "Part Two", and a wrong match moves where audio is cut, while a missed match only leaves a length empty. A donor lists only lengths for tracks the release lacks (`matched` of `missing`), keyed by the server's track index plus `positions` (index -> Discogs position); donors that fill nothing are dropped. A donor is also compared with the lengths the release already has: it **disagrees** when one differs by more than max(`DISAGREE_MIN_S` 10 s, `DISAGREE_FRACTION` 5 % of the release's length); `compared`/`disagree` are the counts and `compared_indexes`/`disagree_indexes` the tracks (server indexes like `lengths`, and `positions` covers them too, so the client places them by position like lengths and skips unplaceable ones). Disagreeing donors are sorted after agreeing ones, never dropped (the release's own length may be the wrong one), and do not count for the early stop. The reply is `{donors, checked, versions}` (`find_length_donor_report`): `checked` = versions actually read (failed fetches excluded), `versions` = the master's total minus the release itself (null if Discogs gave none), so an empty result can say how far it looked (`donorEmptyText`). Errors: `ReleaseNotFound` (a real Discogs 404 only) -> 404; Discogs unreachable, every donor fetch failing, or a malformed payload -> 502. A lookup in which any fetch failed is not cached, and concurrent lookups for one release share one run (`_donor_inflight`; a waiter polls the cache in `DONOR_WAIT_SLICE_S` slices and takes over after `DONOR_WAIT_TIMEOUT_S`, one deadline per owner Event, and an owner only removes and sets its own Event); reports are deep-copied on every return path and kept in an LRU of `DONOR_CACHE_SIZE` (128); a 502 is logged with its traceback; the path id is 1..`MAX_DISCOGS_RELEASE_ID`. `DiscogsRelease.images` is read from the raw payload (the library attribute refetches the release when the key is missing). The client places each length by **position**, never by index (the tracklist may have been split, gained a custom track or taken a title source since: `donorTrackIndex` accepts only the one track with that position that is not `custom`, not a split part (`umbrella`) and not placed by the title source; unplaceable or ambiguous entries are skipped). The UI recomputes the list against the current lengths and chosen sides with the same rule (`visibleDonors`, `donorFills`, "fills N of M missing"); `compared`/`disagree` are recounted for the chosen sides from the index lists (`donorPlacedCount`, falling back to the server totals without lists), agreeing donors are listed first and a disagreeing one carries the note "Lengths differ from this release on N of M tracks" (`donorDisagreeText`). "Use these lengths" (`applyDonor`) is copy-on-write (the release object may be a search result or another workspace's): it fills only the missing lengths of the chosen sides, marks them in `lengthsBorrowedFrom` (a list: a second borrow keeps both sources), re-detects through `afterTargetsChanged` (ask-first banner after hand edits) and offers Undo (puts the original object back and re-detects; refused by identity, like the other release Undos, once any later edit - custom/renamed track, split, title source, another pick - replaced the copy, so that edit is never discarded). A borrow also **re-suggests the sides** when the suggestion reason is `default` (no lengths when picked) and the user has not touched the sides (`sidesTouched`: set by the chips and presets even when the pick equals the default, reset by `applySideSuggestion`/`changeRelease`/a new recording, saved in the workspace (`WORKSPACE_ADDITIONS`, old saves read as untouched) and in the re-analysis snapshot): `applySideSuggestion` runs, the mapping resets only if the sides changed, and detection runs once. Undo always restores `suggestedSides`, the reason and `sidesMatchedByDuration`; it restores `selectedSides` only when the borrow changed them, the user has not picked sides since and the selection still equals the re-suggestion, and the mapping state (`customMapping`, `trackMappingReversed`, mismatch) only while `detectedTracks` is the same array of the same length and the mapping is still exactly what the borrow left (a dropdown or reverse change made since is the user's and is never overwritten), else `resetMappingToTargets()` (a re-detection, delete, split or restored workspace replaced it; a workspace restore also replaces the release object, so Undo is refused then by identity). app.js must not call `Array.prototype.at` (WKWebView before Safari 15.4; `borrow_lengths.test.js` greps for it). Split / Keep as one track is copy-on-write too. A reply that a Change release, a new pick, a file switch, Undo, or a custom/rename/delete/split edit has superseded is dropped (`_donorSeq`, `resetDonors`). Tags still come from the selected release.
3c. Title source: `ProcessRequest.title_source` `{release_id, replace_position, donor_position|null, assignments:[{position, source}]}` (`OutputSpec.title_source`, album members must agree) takes one work's movements/titles from another Discogs release; the pipeline fetches that donor through the release cache and `metadata_handler.with_borrowed_work` swaps them in (before `with_custom_tracks`) on a per-job copy. Borrowed tracks/parts take their credits from the title source only (`credits_resolved`; the primary's release credits don't apply), and the donor's release-wide conductor/ensemble fill those roles on the primary's other tracks that have none (`fallback_credits`; never composers or soloists). UI: "Use movements from another release" (Release card, hidden while locked or once set) borrows a work's movements when the selected release lists the work without them (e.g. 2 parts vs 23 movements). The panel takes a release link/number (`loadMovementsDonor`, the own id and master links refused inline), preselects Replace/With by normalized title (`normalizeWorkTitle`) and, when the work crosses a side change, defaults the "Side B starts with" select from `GET /api/scan/{id}?side_changes=N` (`measureMovementTargets` + `defaultMovementSplit`; not measurable -> proportional with a muted note). Positions come from the replaced slots grouped by side (`borrowedPositions`: one movement keeps the slot, bare `A` -> A1..An, `B1` -> B1.1..), refused on a collision. Apply is one copy-on-write edit that inserts the movements as an unfolded umbrella (or plain tracks for "All tracks"), sets the workspace field `titleSource` (cleared by `selectRelease`, in `exportSignature`, sent as `title_source` by `buildExportRequest`), re-detects (ask-first after hand edits) and offers Undo; one title source per recording.
4. Merged track table: detected tracks, Discogs mapping, ignore/inline-edit times, delete. The **Length** column is an input (`setTrackLength`, `parseLengthInput`: m:ss, m:ss.s, h:mm:ss or seconds): end = start + length). **Touching cuts move together** (`applyTrackBounds`, `TOUCHING_CUTS_S` 0.05 s; typed Start/End/Length and region drags alike): a next track that started at the old end follows the new end, a previous track that ended at the old start follows the new start, so no stretch of audio is left in no file; when a neighbour *followed* a shrinking edge (not pushed by an overlap), an info toast offers "Leave a gap" (`offerGapAfterFollow`), which puts that neighbour's cut back, the only way to separate touching tracks (a newer offer replaces the older; the action does nothing once the file switched or locked, the tracks were replaced, either cut moved, or the neighbour would drop under 1 s); a real gap stays a gap (a leftward end move enlarges it), neighbours are otherwise only pushed on overlap, every track keeps `MIN_TRACK_LENGTH`, a whole-region move keeps its length and shifts at the recording's end or a neighbour, and an edit that cannot fit (the 1 s floor would pass the recording end or the next cut, or a track already too short would have to move against the drag) is refused. A drag that ended elsewhere than asked says why in an info toast (past the recording's end, or the 1 s floor; `REGION_CLAMP_TOLERANCE_S`). A length typed as `3.45` (digits, a dot, two digits: `MINUTES_DOT_SECONDS_PATTERN`) is **refused**, not read as 3.45 s: the toast says "Type 3:45 for minutes and seconds." with a "Use 3:45" action (it captures the track by identity and the file id, and does nothing if the recording is no longer open, is locked, or the length changed meanwhile); seconds of 60 or more (`3.75`) and a single digit on each side of the dot (`3.5`: 3:05, 3:30 or 3:50?) are refused with only the generic m:ss hint, while `45.5` is still 45.5 s. The Length input has no `inputmode="decimal"` (it would hide the colon), and `setTrackLength` / `applyTypedBounds` return early on a locked recording (`currentLocked`, resetting the field). Typed Start/End/Length edits are **refused** with a warning toast naming the reason, and the field is reset (`typedBoundsProblem`, `applyTypedBounds`), when the end would be at/before the start, the track would last under `MIN_TRACK_LENGTH` (1 s), or a neighbour (ignored or not) would drop under 1 s; a neighbour only counts when the edit shrinks it, so an already-short one never blocks an edit that does not. A typed End/Length past the recording is capped at its end (`recordingEnd`; Length says so). Dragging a region still clamps. The table header and each row are separate grids, so `.track-grid` must not have auto/content-sized columns other than the one fr column (it did, and every header after Start–End sat a column to the right); the header and every row also sit in identical `.track-head` / `.track-row` wrappers (same transparent 4 px left border, width = grid + border; the playing row only recolours it), and separators live in those classes. Alpine 3.17 wipes a static `style` when the same element has a string `:style`: use an object `:style` or classes (`tests/frontend/track_table_markup.test.js` checks all of index.html). An ignored row dims its data cells only, never its buttons; its Pause stays enabled while that row plays. The waveform (WaveSurfer, draggable regions, dashed ghost markers = Discogs-expected breaks) has a Play/Pause toggle (Space), cut-point audition and zoom; header Play, zoom, the row buttons and Space wait for `playerReady` (waveform built, not loading, duration known) and never for an export lock. The track-table card also shows with 0 tracks while the count warning is up (`showTrackCountMismatch`: the mismatch flag, except during the first detection), so Smart rescan stays reachable after a failed or empty detection; its header and table need tracks. Each row's Discogs-track dropdown ends with "➕ Custom track…" (inline form: position, title) and has a Rename button; entries are flagged `custom` / `renamed` (`originalTitle` kept) in `selectedRelease.tracks`, edited copy-on-write (the release object can be shared with another workspace), never re-detect or move a cut, and come with an Undo toast. Rename on a row whose track other rows share saves a new custom track for that row only ("Rename all N" retitles the shared entry), and a custom track's position is editable (`editCustomTrack`). Export sends them as `custom_tracks: [{position, title}]` (`CustomTrack`, `OutputSpec.custom_tracks`); the pipeline tags a per-job copy via `metadata_handler.with_custom_tracks` (the cached release is never mutated), so numbering/totals include them. Positions use `PART_POSITION_PATTERN` (`CustomTrack` pattern; mirrored by `POSITION_RE` in app.js): a rename or add at another shape is refused in the form, never sent, and a 422 `detail` list is shown as text (`detailText`). Renames count toward `MAX_CUSTOM_TRACKS`; titles take no control characters. Undo of a rename restores the release only; Undo of add/move/remove restores mapping, reversed flag and sides only while nothing changed them since (else `resetMappingToTargets`). The open form closes on every mapping, ignore, delete, split, Reverse or restore; focus goes to the title (position for add) and back to the row's control. A folded index track cannot be renamed (split it first); `with_custom_tracks(release, custom_tracks, split_works)` renames a part at the umbrella's shared position only for a splittable work listed in `split_works`; a custom track on a Various-artists release has no ARTIST tag. A new track is never sorted inside a split work's parts (`sortedInsertIndex` pushes it past the run, as the server's one-track umbrella orders it) and merging removes exactly the tracks of that work (`isPartOf`); `with_custom_tracks` renames a part only for a splittable work listed in `split_works`, else the position is a new track. An album job merges its recordings' custom tracks.
5. "Audio processing" panel in the Export card (below the track table) (rumble filter, hum removal + 50/60 Hz, click & pop removal Off/Light/Medium/Strong, hiss reduction + Light/Medium/Strong, album gain, ReplayGain tags; each saves as the default immediately (`saveExportDefault`: one `PUT /api/config` at a time through the module-level `exportDefaultSaveChain`, so quick clicks cannot swap replies and leave `config` stale) and mirrors the Settings modal; hum/hiss are off by default, and a detected hum shows a muted "Hum detected at 60 Hz (−48 dBFS) — Turn on" hint), with an optional A/B test on one track (`POST /api/restoration-test` `{rumble, declick, hum_filter, hum_freq, hiss_reduction, album_gain, album_ranges?}`; legacy `restore` bool = rumble + light), then export. `POST /api/process` takes `rumble_filter`, `declick`, `hum_filter`, `hum_freq` (50|60; the old `hum_freq` field alone is ignored), `hiss_reduction` (legacy `restoration_level` 1 = rumble + light).
6. There is no `alert()`/`confirm()`: `notify()` toasts (info/success auto-dismiss, warning/error sticky, hover pauses) and inline notices. Destructive actions run immediately with an Undo toast (file removal defers `DELETE /api/queue/{id}` ~8 s; delete track and re-analyze restore a snapshot).

**Processing pipeline** (`POST /api/process` -> `backend/sessions/pipeline.py`, run in a worker thread):
1. Fetch release from Discogs (server-side cached)
2. Apply the user's track->position mapping (A1, B2, etc.)
3. Create output folder: `{Artist} - {Album}/`; download + embed cover art
4. If album gain is on: measure all active ranges once (after the clean-up filters) and derive one gain
5. For each track: ffmpeg extract through the shared filter chain (rumble, hum notch, declick, hiss reduction, gain, dither) -> encode -> tag -> rename. `extract_track` returns False on an ffmpeg failure or timeout (`extract_timeout_s`); the pipeline then removes the partial temp file and fails the job ("Could not extract track A1 ..."), never tagging or keeping it. An album job member fails the same way (that member's status is `error`; shared tags and ReplayGain come only from the successful members' files)
6. If ReplayGain is on: measure the final files and write track + album tags
7. Broadcast completion via WebSocket

**Upload session storage:**
- Source file: `VINYLFLOW_UPLOAD_DIR/{file_id}/source.{ext}` (upload) or the original file in the import folder (`Session.in_place`; never inside or linked from the session dir)
- Derived files (MP3 preview, peaks, `envelope.npy`, click/silence caches, A/B renders) always live in `VINYLFLOW_UPLOAD_DIR/{file_id}/`; all cleanup is `rmtree` of that dir only, so an in-place source is never deleted. An import dir overlapping the uploads dir is refused. A vanished in-place source gives HTTP 410, and one changed since its import (size or mtime) 409, from every endpoint that reads it (`_require_source`). An export never writes over its own source (`pipeline.run` checks every temp and final path first; only its own: another recording's source in the same output folder, e.g. an album job member, is not checked). Upload/import prep (MP3 preview + one decode for envelope and waveform peaks) runs `PREP_CONCURRENCY` (2) files at a time; the decode spools to a temp file (~16 KB per second of audio, ~144 MB for 2.5 h) rather than RAM, so prep needs that much free temp disk
- Output: `DEFAULT_OUTPUT_DIR/{Artist} - {Album}/{position}-{title}.{fmt}`

---

## Key API Endpoints

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/api/upload` | Upload WAV/AIFF, create session UUID, queue MP3 preview |
| GET | `/api/import` | Import folder listing `{enabled, dir, error, files: [{name, size, mtime, stable, imported_id, imported_status}]}` (recursive ≤3 levels, hidden/`._*` skipped, ≤500) |
| POST | `/api/import` | `{names?, paths?, locked_ids?}` -> in-place Sessions (same shape as upload + `in_place`; `skipped` with reasons). `names` must resolve inside the import dir; `paths` only if granted by the desktop file dialog. A file changed since its import (size or mtime) starts a new session and the entry carries `replaces: <old id>`, refused during its export or when named in `locked_ids` (the browser's queued exports, unknown to the server) |
| POST | `/api/analyze` | Silence detection -> track boundaries (from the cached envelope) |
| POST | `/api/rescan` | Smart Rescan: sweep detection settings to hit an expected track count |
| POST | `/api/analyze-guided` | Guided detection: expected count + Discogs lengths -> snapped boundaries |
| GET | `/api/scan/{file_id}?side_changes=N` | Background scan status (music span); N in 0-8 also returns `side_changes: [[start, end], ...]` (longest non-music stretches, time order) |
| GET | `/api/preview/{file_id}/{track_number}` | Generate 30s MP3 preview |
| POST | `/api/clicks/{file_id}` | Start/join a click scan `{declick}` ("off" scans at medium); cached result returns at once |
| GET | `/api/clicks/{file_id}?declick=` | `{status: none/running/done/error, progress, strength, requested, times?}` (WebSocket `click_scan_progress` / `click_scan_complete`) |
| GET | `/api/hum/{file_id}` | `{detected: 50\|60\|null, level_dbfs, prominence_db, harmonics, analyzed_s, noise}` — hum detector + noise profile over the silent stretches (lead-in / gaps / run-out, ≤30 s decoded); cached as `silence_analysis.json`; the frontend calls it when the scan completes |
| POST | `/api/restoration-test` | Render one track original / processed / removed (A/B test); `album_ranges` entries are `[start, end]` or `[start, end, declick]` |
| GET | `/api/restoration-test/{file_id}/{name}` | Serve an A/B render (`rt(orig\|proc\|diff)_<12hex>.flac`) |
| GET | `/api/waveform-peaks/{file_id}` | Equal-width peaks at ≤10 ms per bin from `peaks_v2.json`, written by prep's single decode (the request waits for it) and served as the file's own bytes (`FileResponse`, never parsed and re-serialised on the event loop: ~13 MB for 4 h). Only if prep's peaks write failed does the request decode itself (concurrent requests each decode; a recording removed meanwhile still gets the reply, nothing is written) |
| GET | `/api/audio/{file_id}` | Playback with HTTP Range; every single range item longer than `AUDIO_RANGE_CAP_BYTES` (8 MiB, `open N-` or closed `N-M`: WebKit always asks closed) is answered as a capped 206 (`_cap_long_ranges`; browsers ask for the next piece, so a seek never reads the rest of a 1.4 GB file; first Range header only, suffix `-N` untouched, numbers judged by value). Default: the pinned MP3 preview only, never the source: it waits up to `AUDIO_PREVIEW_WAIT_S` for the encode shared with prep (`start_preconvert`), then 503 + `Retry-After` while still running, 503 when it failed (remembered per session in `_preconvert_failed`, cleared when an import reuses the session). `?wait=0` is the non-waiting probe. `?precise=true` streams the source WAV itself (a `.wav` only: an AIFF source always gets the MP3 preview); one `os.stat` in Starlette's worker pool (`run_in_threadpool`, not asyncio's default executor, which on-demand MP3 encodes hold for their whole run), 410 if the file vanished (an in-place source also goes through `_require_source`: 410/409) |
| POST | `/api/search` | Discogs search `{query, max_results (1..`SEARCH_MAX_RESULTS` 100, else 422), page}` -> `{results, has_more}`; 12 per page in the UI, "Load more" up to `SEARCH_MAX_PAGES` (3) fetches per query; a Load more that adds nothing says "No more results." on the last page, else "No new results on this page." (the button stays). The page size is set on the result list, never as a `per_page` search field (the library appends its own, so Discogs got two) |
| GET | `/api/release/{release_id}` | Full release + tracklist (cached) |
| GET | `/api/release/{release_id}/description` | `{status: found/none/error, text, title, url}` (album's Wikipedia lead paragraph; `{status: disabled}` without a lookup when the setting is off) |
| GET | `/api/release/{release_id}/length-donors` | `{donors: [{release_id, label, year, country, format, matched, missing, lengths: {"<track index>": "m:ss"}, positions: {"<track index>": position}, compared, disagree, compared_indexes, disagree_indexes}], checked, versions}`: other pressings of the same master whose titles match exactly after normalisation and that fill a length the release lacks, those whose lengths disagree with the release's own listed last (rate-limited, <=12 fetches, cached unless a fetch failed; 404 only for a real Discogs 404, 502 when Discogs is unreachable; progress via WS `donor_progress`) |
| POST | `/api/process` | Start background processing job |
| GET | `/api/process/{job_id}` | Poll job status |
| POST | `/api/process-album` | `{job_id: UUID, files: [ProcessRequest, ...]}` — reserve and export a shared-loudness group sequentially |
| GET | `/api/process-album/{job_id}` | Group preparation, per-file progress/outcomes, common gain, and warnings |
| GET/DELETE | `/api/queue`, `/api/queue/{file_id}` | Manage upload queue |
| GET/PUT | `/api/config` | Read/write settings |
| POST | `/api/setup/discogs-token` | Save Discogs token |
| GET | `/api/update-check` | `{status: current/available/error/disabled, current, desktop, latest?, release_url?, download_url?}`: `version.__version__` vs GitHub `releases/latest` (`update_check.UpdateChecker`; cached 6 h, a failure retried after 30 min; `disabled`, with no request, when `check_updates` is off). A desktop build reports `available` only once the release has its platform's zip (`desktop_asset_name`), and links the install page; Docker/source link the README's Updating section. An odd tag never counts as newer |
| WS | `/ws` | Real-time progress updates |

---

## Environment Variables

All set by `desktop_launcher.py` before starting FastAPI. **Never hardcode paths in api.py or audio_processor.py.**

| Variable | Set by | Purpose |
|----------|--------|---------|
| `VINYLFLOW_CONFIG_DIR` | launcher | Platform config dir (AppData / Library / .config) |
| `VINYLFLOW_UPLOAD_DIR` | launcher | Temp uploads dir |
| `VINYLFLOW_ALLOWED_HOSTS` | user / compose | Extra comma-separated Host names (e.g. `nas.local`) beyond localhost, `*.localhost` and IP literals; read per request |
| `VINYLFLOW_FFMPEG_PATH` | launcher | Absolute path to ffmpeg binary |
| `DEFAULT_OUTPUT_DIR` | launcher | Default output folder |
| `VINYLFLOW_IMPORT_DIR` | launcher / compose | Import folder read in place (desktop `~/Music/VinylFlow/Incoming`, Docker `/app/incoming` mounted `:ro`). settings.json `IMPORT_DIR` overrides; **not** settable via `PUT /api/config`, so a web page can never widen what is importable (defence in depth beside the same-origin guard). Unset = import disabled |
| `DISCOGS_USER_TOKEN` | user / settings.json | Discogs API token |
| `DISCOGS_USER_AGENT` | user / settings.json | Discogs API user agent |
| `DEFAULT_SILENCE_THRESHOLD` | config | Silence detection threshold (dB) |
| `DEFAULT_MIN_SILENCE_DURATION` | config | Min silence gap (seconds) |
| `DEFAULT_MIN_TRACK_LENGTH` | config | Min track length (seconds) |
| `DEFAULT_FLAC_COMPRESSION` | config | FLAC compression level 0–8 |
| `RUMBLE_FILTER` | config | Rumble high-pass on/off, default off (on when the legacy `RESTORATION_LEVEL` is 1). settings.json `RUMBLE_FILTER` first, else this env var (parsed by `_as_bool`: `1`/`true`/`yes`/`on`) |
| `DECLICK` | config | Click & pop removal `off` (default) / `light` / `medium` / `strong`, case-insensitive; an empty or unknown value means `off` (`light` when the legacy `RESTORATION_LEVEL` is 1). settings.json `DECLICK` first, else this env var |
| `HUM_FILTER` | config | Mains-hum notch on/off, default off. settings.json first, else this env var (`_as_bool`) |
| `HUM_FREQ` | config | Hum frequency `50` / `60` (default 60); anything else means 60. settings.json first, else this env var |
| `HISS_REDUCTION` | config | Hiss reduction `off` (default) / `light` / `medium` / `strong`, case-insensitive; an unknown value means `off`. settings.json first, else this env var |
| `HISS_STRENGTH` | config | Remembered hiss strength `light` / `medium` / `strong`; empty or unknown means the active `HISS_REDUCTION` level, else `light`. settings.json first, else this env var |
| `BIT_DEPTH` | config | FLAC/AIFF depth `source` (default) / `24` (exact match); an empty or unknown value means `source`. settings.json `BIT_DEPTH` first, else this env var |
| `ALBUM_GAIN` | config | One gain for the whole album, default off. settings.json first, else this env var (`_as_bool`) |
| `REPLAYGAIN` | config | ReplayGain 2.0 tags, default **on**. settings.json first, else this env var (`_as_bool`) |
| `ALBUM_DESCRIPTION` | config | Wikipedia lead paragraph in the Comment tag, default off. settings.json first, else this env var (`_as_bool`) |
| `TEMP_TTL_HOURS` | config | Temp file cleanup timeout |
| `CHECK_UPDATES` | config | New-version banner on/off, default on. settings.json `CHECK_UPDATES` first, else this env var. `DISMISSED_UPDATE` (settings.json only, `PUT /api/config` `dismissed_update`, must parse as a version or 422) is the version whose banner was dismissed |

**Config priority (highest → lowest):** `settings.json` → `.env` → environment vars → code defaults

---

## PyInstaller / Bundling Rules

These rules are **critical** — violating them breaks the bundled app silently.

1. **Never exclude** `pythonnet`, `clr`, `clr_loader` from spec — pywebview's `edgechromium` backend needs them on Windows.
2. **Collect** `certifi` data files in spec so `cacert.pem` is present → HTTPS to Discogs works.
3. **Collect** `pythonnet` data files so `Python.Runtime.dll` is bundled.
4. **UPX exclusions** — both must be in `upx_exclude`:
   - `Python.Runtime.dll` — UPX corrupts .NET assemblies
   - `ffmpeg.exe` — UPX-packed ffmpeg is flagged by Windows Defender
5. **Runtime hook** `rthooks/rthook_vinylflow.py` runs before any import; sets:
   - `PYTHONNET_RUNTIME_DLL` → bundled `Python.Runtime.dll`
   - `SSL_CERT_FILE` + `REQUESTS_CA_BUNDLE` → bundled `cacert.pem`
6. Bundle `backend/static/` as data files so the frontend is served correctly.

---

## FFmpeg Usage Rules

- `audio_processor.py` **must** call `_ffmpeg()` helper (not hardcode `"ffmpeg"`) — reads `VINYLFLOW_FFMPEG_PATH`.
- Use `encoding='utf-8', errors='replace'` on subprocess calls — **not** `text=True` (breaks on Windows with non-ASCII).
- `desktop_launcher.py` `_bundled_ffmpeg_path()` must try **both** `ffmpeg.exe` (Windows) and `ffmpeg` (macOS/Linux).

---

## Frontend Notes (app.js / index.html)

- **No build step, fully offline** — Alpine.js, Tailwind (v3 Play script), WaveSurfer + regions are vendored, version-pinned, in `backend/static/vendor/` (versions, SHA-256, update steps in its README). `tests/test_vendor_offline.py` fails if index.html loads anything external or a hash drifts. Don't add CDN tags.
- All UI state lives in one Alpine.js `x-data` object (see `app.js`).
- **WaveSurfer.js** handles waveform rendering with draggable region markers for track boundaries. WaveSurfer objects are stored via `markRaw` (`__v_skip`) so Alpine never proxies them (proxied regions break WaveSurfer's own identity checks). Its native scrollbar is hidden (`hideScrollbar`); `bindWaveScrollbar` drives an always-visible scrollbar under the waveform (`waveView` = visible fractions; `aria-hidden`, pointer-only) that shows when `waveScrollable` (wrapper wider than the view by more than `WAVE_SCROLLABLE_MIN_OVERFLOW_PX` 1 px: WaveSurfer's `Math.ceil` makes fit 1 px too wide). One thumb geometry serves drawing and dragging (`waveThumbFractions`/`waveThumbGeometry`/`waveStartForThumbLeft`; `WAVE_THUMB_MIN_PX` 24 mirrored by the CSS, which reads `--thumb-span`/`--thumb-position` from `waveThumbStyle`); a press is on the thumb as drawn, the grab offset is in pixels, and `lostpointercapture` ends a drag. Thumb colour #6B6B67 on #E7E5E0 (4.25:1, WCAG 1.4.11). `followPlayhead(false)` (WaveSurfer `options.autoScroll`) is set by a scrollbar press and by a wheel zoom that really zooms; `seekTo` and `startPlayback` turn it back on, the 🔍 buttons leave it alone. `fitToWidthZoom` (0 for an unknown width/duration: WaveSurfer `zoom(0)` fills the parent) is the zoom-out floor; `effectiveZoom` = max(`currentZoom`, live `fitZoom`) feeds `zoomIn`/`zoomOut` and the preview-fallback `_restoreZoom`; the initial zoom is min(fit, `MAX_INITIAL_ZOOM_PX_PER_SEC` 200).  `tameRegionDragScroll` overrides the regions plugin's `adjustScroll`: a whole-region drag of a region wider than the view used to flip the view between its start and end on every pointer move; now it follows the leading edge (start when dragging left, end when right; direction fixed from the pointerdown position) kept `DRAG_EDGE_MARGIN` (15 %) in from the screen edge. ⌘/Ctrl + wheel (Ctrl on Windows and Linux; Chromium and Firefox also send a trackpad pinch this way) and WebKit's `gesturestart`/`gesturechange`/`gestureend` pinch (`scale` is cumulative since gesturestart, so the target is the zoom at gesturestart times `scale`; while a gesture is active Ctrl + wheel is prevented but does not zoom, so one pinch never zooms twice) zoom around the pointer (`wheelZoom` / `zoomAroundPointer`, `WHEEL_ZOOM_RATE`; a gesture event without `clientX` anchors at the view centre), between fit-to-width and `MAX_ZOOM_PX_PER_SEC` 500; a step is a no-op when relatively tiny (`WHEEL_ZOOM_MIN_RELATIVE_STEP`), when it lands on a clamp bound within a pixel of the rendered width, or while the scroller has no width. A plain wheel is left to the page (a mainly horizontal one, or Shift + wheel, over a scrollable `#waveform` also stops following, without being prevented; over the scrollbar or overlay it scrolls nothing and changes nothing). Wheel, scrollbar press, pinch and horizontal swipes all stop playback pulling the view back. The wheel and gesture listeners sit on `#waveform-area`, the wrapper around the waveform, its loading overlay (and the click density strip inside the WaveSurfer wrapper) and the custom scrollbar, and Cmd/Ctrl + wheel there is prevented while a waveform is bound, so the page does not zoom over any of it; the gesture listeners are also on WaveSurfer's scroller, inside its shadow root, in case WebKit's gesture events are not composed (an event that bubbles from there to the area is handled once: WaveSurfer rounds the rendered width up, so a second pass would zoom again), and `gestureend` is also heard on the document (capture), since a pinch can end outside the area. All of them belong to one waveform and are removed on its `destroy`. Real trackpad pinch in Safari/WKWebView is not covered by the Node tests (`tests/frontend/wave_pinch.test.js`).
- WebSocket (`/ws`) receives real-time progress updates during processing.
- **New-version banner:** `init()` calls `loadUpdateCheck` without awaiting it (it runs twice, and `saveConfig` calls it again; `_updateCheckSeq` drops an older reply); `showUpdateBanner` = status `available` and `latest !== config.dismissed_update`. "Dismiss" (`dismissUpdate`) saves only `dismissed_update` in settings.json, not web storage (the desktop window starts with empty storage every launch), and updates `settingsSnapshot` so Settings' Cancel does not bring it back (`tests/frontend/update_banner.test.js`). The Settings switch `check_updates` edits `config` like the other Settings fields.
- **ffmpeg errors in the UI:** `describe_error` (api.py) turns a failed ffmpeg run (`CalledProcessError`) into "FFmpeg failed: <last `FFMPEG_ERROR_TAIL_CHARS` (600) of stderr>", or the exit code when ffmpeg printed nothing; guided/silence detection, Smart Rescan, the background scan and waveform peaks use it, since `str()` of the exception is only the command line with local paths.
- **Real-browser checks** (`tests/e2e/browser/`, not in CI): for what the Node logic tests can't see (layout, WaveSurfer, Alpine rendering), a script runs the real app in headless Firefox against the backend in a `--network none` container with Discogs faked (`server.py`), calling the app's own methods, and exits non-zero when an expectation fails. Copy a script for a new flow; its README has the commands.
- **Audio panel accessibility:** the panel's toggles (`.panel-toggle`) and strength segments (`.panel-segment`) have a dark focus ring and a check mark on the selected state (never colour alone); helper text uses #5E5E5A, links #8A5F00 (AA on the card).
- **Workspace recovery:** the browser saves per-session editing state under `vinylflow.workspaces.v1` in localStorage. Startup checks `/api/queue` before offering resume; deleted/expired server sessions are dropped. "Pick up where you left off" (`recoverableFiles`) lists only recordings with saved work (a release picked or tracks detected) or an export running; untouched imports are left to the Queue. File switches preserve work. Resume restores paused without Discogs search or detection. Audio, source paths, and credentials are never stored; this does not survive a server restart that clears the session store.
- **Export locks:** only the recordings being exported are read-only (`isLocked`: processing / queued / uncertain / unfinished album job); switching files, editing others and Settings Save work during exports. The waveform player stays usable on a locked recording, but its regions can't be dragged. So do the playback controls in the track table (▶️, ⇤, ⇥) and the A/B player: the lock is a set of narrow disabled `display: contents` fieldsets plus explicit `:disabled` bindings, never one fieldset around a playback control (it would disable its Pause); `tests/frontend/export_lock_playback.test.js` checks both sides. Process & Save while something exports freezes the request and queues it (browser-side FIFO, one export in flight; `uncertain` halts the queue). Process all ready waits until nothing runs or is queued.
- **Playback source:** the waveform plays `/api/audio/{id}?precise=true` (original WAV); if the browser can't play it (`canPlayType`, or the media element's own error code 3/4) it reloads once from the MP3 preview, keeping position and zoom, with a muted notice. WaveSurfer re-emits EVERY media error as `error(undefined)` before our media listener runs, so that event alone never triggers the fallback: only code 3/4, or a fallback already in flight (absorbing its twin); anything else shows the player notice with a message from `MEDIA_ERROR_MESSAGES`. `_audioSource` is `markRaw` (it holds ~240k peaks; the fallback reuses the same array) and its `generation` rises on fallback, so a `play()` started on the WAV that rejects afterwards is ignored; `startPlayback` also ignores `AbortError` (pause before playback began) and a replaced waveform, and on a genuine failure sets `isPlaying=false` and pauses the element so the next click plays. `media.preload` is `'metadata'` (the original WAV is hundreds of MB). A held Space repeats keydown: `preventDefault` (no page scroll) but toggle once. `destroyWaveform` resets `waveformLoading` and removes the fallback player. **Preview-only server:** `/api/audio` without `precise` never serves the source, so when the preview fails too, `explainPreviewFailure` shows the player's message at once, then probes `?wait=0` with `Range: bytes=0-1`: a not-ok reply replaces the message with the server's `detail`; a 503 with `Retry-After` ("still being prepared") is polled every `PREVIEW_POLL_INTERVAL_MS` up to `PREVIEW_POLL_MAX_MS`; an ok reply reloads the preview once (`previewRetried`, via `reloadPreview`, which the WAV fallback shares); one probe loop per error and its WaveSurfer twin (`probing`); a reply for a switched file or replaced waveform is dropped. `scalePeaksToRecording` scales to max(99.9th percentile, loudest/8), clipped at +-1 (the percentile is read from a 65 536-bin histogram, never a sorted copy: within loudest/65536 above the exact value), so a needle-drop thump does not flatten the music. **Volume and fallback player:** the Volume slider (`playerVolume`, `PLAYER_VOLUME_STORAGE_KEY`, `setPlayerVolume`) is applied to the media element on every build and to the fallback; when the waveform build fails (`initWaveform` catch, only for the current build: `built` / `isCurrentBuild()` after every await, in the catch and the `ready` 100 ms timer) the half-built waveform is destroyed and a plain `<audio controls>` plays the preview URL (`fallbackAudioUrl`), the waveform box, readout and tip are hidden and Space is ignored while it shows. Anything that changes `currentFileId` (`selectFile`, `resetForNextFile`, `closeCurrentFile`) destroys the waveform and fallback first. A media `error` also ends `playerBuffering` (one `error` listener shared with the preview fallback). **Space:** `init()` runs twice (Alpine and `x-init="init()"`), so `bindGlobalListeners` binds the document listeners once (module flag `globalListenersBound`). Space is not taken from fields, selects, textareas, `<summary>`, contenteditable, nor while Settings/setup or a right-click menu is open; a range input does not own it. A BUTTON, checkbox, radio input or SELECT keeps Space only when keyboard-focused (`SPACE_POINTER_RELEASABLE_INPUT_TYPES`; text, number, search and other inputs, textareas, contenteditable and the A/B scrubber always keep it): focus origin comes from capture-phase pointerdown/pointerup/pointercancel/focusin (`_pointerFocus`, a `markRaw` holder), because `:focus-visible` cannot tell them apart. While Settings, setup or a right-click menu is open, or there is nothing to play (neither the A/B test playing nor a usable waveform, e.g. before a release is picked or with the fallback player), a pointer-focused checkbox, radio button or select keeps its Space; a button is still never pressed by it. A pointer-focused one of these never gets pressed (toggled, opened) by Space: no modifiers -> keydown prevented, claimed, keyup cancelled and playback toggled (or the A/B test paused); with Ctrl/Alt/Meta only the keyup is cancelled. `_spaceClaimedByPlayer` is reset at the top of each unhandled Space keydown.
- **Shared measurement:** `measure_sources` runs the per-recording native peak pass only when sample rates or channel counts differ; uniform groups use one combined pass. All-mono groups stay mono (otherwise the skipped native pass would leave the peak ~3 dB low); mixed groups fold mono at 0.70711 (same loudness as ffmpeg's implicit −3 dB upmix).
- **Batch export and shared loudness:** `Process all ready` freezes per-file requests. Same-release/same-format recordings with matching album gain/ReplayGain toggles form a server job (`POST /api/process-album`, poll `GET /api/process-album/{id}`). One post-cleanup gain is measured across their explicit active ranges; preserve native peak maxima and never average LUFS. Shared ReplayGain comes from the explicit successful final files, never an output-directory glob. Partial groups get track-only tags and a warning. Group members stay reserved through final tags; do not bypass source/mapping/cleanup guards. Client UUIDs are idempotent and recoverable through `/api/queue`. Completion contexts include every member's signature; changing any member invalidates shared results. Single export and A/B remain local. The browser starts remaining groups; an accepted server group continues through refresh. Release shortcuts remain derived from workspaces.
- **Import retries:** every stable folder row remains selectable; the server reuses the existing session, unless the file changed on disk: then `dropReplacedFile` removes the old entry and workspace, and the editor moves to the new session with a warning. The Add Files card opens on the folder tab only when the folder has recordings (`chooseDefaultImportTab`). "In queue" and "Complete" are distinct. A completed-export signature drives the Process & Save / Complete button; changing export inputs permits another export.

### macOS Context Menu Fix (critical)
WKWebView intercepts right-click before JavaScript sees it. Fix applied in `init()`:
```javascript
// Capture phase — fires before WKWebView's shadow DOM handler
document.addEventListener('contextmenu', e => e.preventDefault(), true);
```
Also: guard `@click.away` with `!$event.ctrlKey` so Ctrl+click (which triggers `contextmenu` on macOS) doesn't immediately dismiss the custom context menu.

---

## Deployment Modes

| Mode | Command | Notes |
|------|---------|-------|
| Docker | `docker compose up` | Recommended for self-hosting. Published on `127.0.0.1` only; LAN access is opt-in via `BIND_ADDRESS=0.0.0.0` in `.env` (no auth, so trusted networks only); LAN by IP works, by hostname needs `VINYLFLOW_ALLOWED_HOSTS` |
| Desktop (bundled) | `VinylFlow.app` / `VinylFlow.exe` | PyInstaller build |
| Local dev | `python desktop_launcher.py` | Opens browser or native window (binds 127.0.0.1) |
| Backend only | `uvicorn backend.api:app --reload` | For API development; `python -m backend.api` binds `HOST` (default 127.0.0.1) |

---

## GitHub Actions

- **Release version guard:** `windows-release.yml` and `macos-intel-release.yml` run `scripts/check_release_version.py <tag>` before building and fail when `version.py` does not match the tag; run it before the local arm64 build too. A stale version would offer itself as an update forever.
- **`windows-release.yml`** — Manual trigger with `tag` input (`upload: false` builds and tests without touching the release). Builds on `windows-latest`, installs FFmpeg via Chocolatey, runs PyInstaller, runs the bundled ffmpeg on its own (version, WAV decode, FLAC and MP3 encode), uploads `VinylFlow-windows-unsigned.zip` to the release. Chocolatey's `ffmpeg` on PATH is a shim that only works on the build machine: `VinylFlow.spec` bundles the real binary through `scripts/build_ffmpeg.py` (`VINYLFLOW_BUILD_FFMPEG` overrides), and refuses a Windows ffmpeg under 5 MB.
- **`privacy-guard.yml`** — Scans commits for secrets.
- **`release-artifact-scan.yml`** — Scans release assets before publishing.

---

## Known Bugs Fixed (Feb 2026)

| File | Bug | Fix |
|------|-----|-----|
| `backend/api.py` | `UPLOAD_DIR` ignored `VINYLFLOW_UPLOAD_DIR` env var (hardcoded `__file__` path) | Read env var at startup |
| `backend/api.py` | `logger` NameError | Define logger before use |
| `config.py` | `config.DEFAULT_SILENCE_THRESHOLD` (uppercase) | Lowercase attribute name |
| `desktop_launcher.py` | `_bundled_ffmpeg_path()` only tried `'ffmpeg'`, not `'ffmpeg.exe'` | Try both |
| `audio_processor.py` | Hardcoded `"ffmpeg"` instead of `_ffmpeg()` | Use helper; use `encoding='utf-8', errors='replace'` |
| `backend/static/app.js` | Right-click opened WKWebView native menu on macOS | Capture-phase `preventDefault` in `init()` |
| `backend/static/app.js` | Ctrl+click dismissed custom context menu immediately | Guard `@click.away` with `!$event.ctrlKey` |
| `VinylFlow.spec` | `ffmpeg.exe` UPX-packed → blocked by Windows Defender | Add to `upx_exclude` |

---

## Audio Formats

- **Input:** `.wav`, `.aiff`, `.aif` — minimum 60 seconds
- **Output:** FLAC (compression 0–8), MP3 (320 kbps), AIFF (PCM, 16- or 24-bit big-endian per `bit_depth`)
- **Filter edges:** filtered cuts (rumble/hum/declick/hiss/gain) are decoded with ~1 s of pre- and post-roll and trimmed sample-exactly afterwards (`padded_window`); unfiltered cuts are untouched (bit-exact).
- **Tagging:** Mutagen handles all three formats; cover art embedded as bytes

---

## Settings (`/api/config`, `settings.json`)

Besides silence detection and `track_numbering`/`output_dir`:

| Setting | Values | Notes |
|---------|--------|-------|
| `output_format` | `flac` / `mp3` / `aiff` | Remembered default |
| `rumble_filter` | bool, default off | `highpass=f=15` |
| `declick` | `off` (default) / `light` / `medium` / `strong` | `adeclick` strength (`DECLICK_PRESETS`); above 48 kHz Medium and Strong run as Light (`effective_declick`, see Loudness). Settings keys `RUMBLE_FILTER` / `DECLICK`; if absent, migrated from legacy `RESTORATION_LEVEL` (1 -> rumble on + light, else off). `PUT /api/config` still accepts `restoration_level` (same mapping); `GET` returns it derived |
| `hum_filter` / `hum_freq` | bool default off / `50`\|`60` default 60 | Mains-hum notch (`HUM_FREQS`); keys `HUM_FILTER` / `HUM_FREQ` |
| `hiss_reduction` / `hiss_strength` | `off` (default) / `light` / `medium` / `strong`; remembered strength default `light` | `afftdn` (`HISS_PRESETS` nr 6/12/20 dB). The UI toggle is off ↔ `hiss_strength`; choosing a strength sets both; `PUT` with `hiss_reduction` wins over `hiss_strength` in the same request. Keys `HISS_REDUCTION` / `HISS_STRENGTH` |
| `album_gain` | bool, default off | One gain for the whole album |
| `replaygain` | bool, default on | ReplayGain 2.0 tags |
| `album_description` | bool, default off | Wikipedia lead paragraph in the Comment tag (key `ALBUM_DESCRIPTION`). The Settings modal edits `config` in place; `openSettings` keeps a copy and `closeSettings` (Cancel/Escape/click-away) restores it, so an unsaved tick never reaches an export request. Only the backend contacts Wikidata/Wikipedia. `ProcessRequest.album_description` may only turn the lookup off (`_resolve_album_description`: setting on and request not `false`; a request frozen with `true` after the setting was saved off skips it); `OutputSpec.album_description` defaults False; album members must resolve to the same value |
| `check_updates` / `dismissed_update` | bool default on / version string or null | New-version banner (keys `CHECK_UPDATES` / `DISMISSED_UPDATE`); the Settings switch is "Tell me when a new version is out". `dismissed_update` must parse as a version (`update_check.parse_version`, at most 32 characters) else 422; the banner's Dismiss saves only that key |
| `bit_depth` | `"source"` (default) / `"24"` | FLAC/AIFF depth. Source depth is probed at upload; unknown -> 24 (never truncates). 16-bit targets get triangular dither only when processing runs (rumble / hum / declick / hiss / gain); unprocessed 16->16 stays bit-exact. MP3 unaffected |

## Tags

- Built once per file (`MetadataHandler._build_tag_set` -> `TagSet`), written by `_apply_vorbis` (FLAC) / `_apply_id3` (MP3, AIFF). Unknown values are omitted, never written empty.
- Artist names: Discogs join strings ("&", ","; fallback ", "), disambiguation suffix stripped ("Nirvana (2)" -> "Nirvana"; also the album folder name). ALBUMARTIST/TPE2 always (release artist, or "Various Artists").
- COMMENT / COMM: "Digitized from vinyl", or with the `album_description` setting on, the album's English Wikipedia lead paragraph + LF + "Digitized from vinyl" (`album_description.compose_comment`). Lookup: Wikidata `haswbstatement:P1954=<master>` (else `P2206=<release>` only when the master search has no hits) -> exactly one item with an enwiki sitelink (several = none, never guessed) -> REST `page/summary` (`type == "standard"`). In-memory LRU per release id (`found`/`none` cached, `error` retried; lock never held across HTTP), 12 s chain budget, stops at the first connection error. The pipeline looks it up for the primary release (before title source / custom tracks) and passes `comment=` to `tag_file` only when found; it runs after the overwrite-source check; an error, or an unexpected exception from the lookup (logged), is a `Warning:` progress event, never a failed job. Wikidata may send `sitelinks: []` for an item without articles: that is none, not an error. Release card preview: `loadAlbumDescription` (from `selectRelease`, `restoreWorkspace`, `saveConfig`, Retry, and a re-analysis Undo that restores a different release; stale replies dropped), shown only while `albumDescription.releaseId === selectedRelease.id`.
- Default numbering is `sequential_disc_per_lp`: DISCNUMBER + TRACKNUMBER with `TRACKTOTAL`/`DISCTOTAL` (ID3 `n/total`). Numbering follows the release tracklist plus the exported positions (`OutputSpec.job_positions`), so a side exported on its own continues after side A; a skipped track leaves a gap. DISCTOTAL = the highest LP the release reaches. Only one repeated letter is a side (`_disc_of`): `CD1` / `DVD1` tracks keep their position as TRACKNUMBER, with no disc or totals. `vinyl` mode writes no totals.
- Compilations (release artist Various): ARTIST = the track's own Discogs artist(s), ALBUMARTIST "Various Artists", `COMPILATION=1` / `TCMP`.
- Classical (release genre "Classical"): COMPOSER/TCOM from composer credits; without one, a lone release artist with no performing credit, unless the release credits a composer anywhere ("Beethoven – Karajan, BPO" names performers too, so no guess; a compilation's track artist is never guessed; a title source's composers only count for its own tracks), ARTIST = soloists, then ensembles, then conductor credited on the track, when that covers every main artist other than the composer (else ARTIST stays the release artist line, or a compilation's track artist), CONDUCTOR/TPE3, ENSEMBLE (TXXX), `PERFORMER=Name (Instrument)` / TMCL, one entry per name; a chorus or choir master is a PERFORMER only, never ARTIST. Only the allowlisted performing roles in `release_credits.py` are tagged; credit track ranges ("A1 to A3", "B1, B2") are honoured (a credit on any movement of an unsplit index track covers the umbrella; "B1" covers B1a/B1.1), unresolvable ones cover nothing. "<voice> Vocals" roles count as performers.

## Detection internals

- **Side flips:** guided requests include `side_breaks`, the track counts before lettered Discogs side changes. A ≥10 s silence near the expected change anchors independent spans for the sides; ordinary gap/scale placement then runs within each span. No hint or no nearby long silence preserves the existing model. Numeric-only positions do not imply a flip.
- **Envelope cache:** the upload decodes the file once (mono, 8 kHz, spooled to a temp file and reduced in blocks: `compute_envelope_and_peaks`) into 10 ms RMS frames, cached as `envelope.npy`, and the waveform peaks (`peaks_v2.json`) from the same decode. Gaps at any threshold, the music span and Smart Rescan are answered in memory from it.
- **Best-match alignment** (`track_boundaries.py`, response `model: "align"`): `smooth_envelope` (310 ms rolling median, removes clicks/thumps) -> `gap_candidates` (strong: quiet runs below span p3 + 10 dB, >= 0.4 s, runs < 1 s apart merged, scored by length + contrast with the music +-8 s; weak: quietest 0.3 s per 5 s window for segues, penalised) -> `align_durations_to_gaps` (vectorised DP over n-1 candidates, minimises sum of `log1p(((L-d)/sigma)^2)` with sigma = 3 s + 3 % per track minus `GAP_STRENGTH_W` (2) x gap strength, doubled at side changes; unknown d = no cost; < 5 s tracks infeasible; < 0.1 s for 45 min; a very long capture keeps its `MAX_ALIGN_CANDIDATES` (2000) strongest candidates: 134 MB, 1.8 s at 99 tracks) -> `onset_cut`: the next song's onset follows the candidate's *last* quiet run of >= `ONSET_LONG_QUIET_S` (1 s) — a merged candidate can contain a soft intro's first notes (rests < 1 s) or run-out thumps before a flip — where the smoothed level rises `ONSET_RISE_DB` (6; `ONSET_FLIP_RISE_DB` 10 in a >= 10 s flip gap) above that run's level, refined on the raw envelope to a >= 50 ms sustained rise (a click is shorter); after a side flip (arm-up silence <= `ARM_UP_DB` -68 dB before the first sound) `_after_needle_drop` skips the thump and lead-in crackle, looking no further than `MIN_ALIGNED_TRACK_S` before the next chosen gap: the change point maximising (median of the next `LEAD_IN_AFTER_S`) - (p90 of the crackle before it), accepted only with score >= `LEAD_IN_MIN_SCORE_DB` (5) and step >= `LEAD_IN_MIN_STEP_DB` (8) so a song starting right after the thump or a very quiet opening keeps the earlier start (side A's lead-in is already trimmed by `music_span`); the next track starts `PRE_ROLL_S` (0.8) before it and the previous track ends exactly there (a gap shorter than `PRE_ROLL_S` + `POST_ROLL_S` (0.5) is shared in proportion), except silence beyond `MAX_TAIL_S` (4 s) after the fade is dropped (digital silence keeps no tail). The first track starts and the last ends `EDGE_PAD_S` (0.5) into the lead-in / run-out. Ghost markers (`expected`) measure from each song's onset, not its padded start. Weak candidates cut contiguously at their dip. Outer edges (music span) are widened by `refine_cuts`, which leaves touching cuts alone. `expected` = this track's start + its own length (the ghost marker); `snapped` = a real gap was used. All constants are module-level and were tuned on real records with `tests/e2e/real_records_eval.py` (needs `records/` + `output/` mounted read-only, see its docstring; caches envelopes in a /work dir; `--set`/`--grid` override constants). The eval also reports **clipped** cuts (track starting after the true onset): the "inside the gap" score cannot see clipping. Synthetic cases: `tests/test_best_match_splits.py`. Not yet measured on classical / segued records.
- **No lengths at all** (`guided_without_lengths`, response `model: "align-even"`, `method: "count"` so the UI draws no ghost markers): sides first. `find_side_changes` takes the (number of `side_breaks`) longest non-music stretches (1 s blocks whose p75 is `SIDE_QUIET_DB` 15 under the median block, runs < `SIDE_MERGE_S` 5 s apart merged, >= `SIDE_MIN_S` 10 s) as strong candidates, so `onset_cut` gives the usual tail cap and `_after_needle_drop` skips the thump and nothing is centred in run-out noise; fewer stretches than side changes are matched to the changes a proportional split puts nearest (the rest are placed by the alignment with the flip bonus). Inside each side span `align_durations_to_gaps` runs on the recording-wide candidate pool (the quiet floor needs the plentiful noise; a span of its own takes quiet music for the floor) against an even split with `sigma_frac` `EVEN_SIGMA_FRAC` (2.5: the prior only breaks ties) and `EVEN_MIN_TRACK_S` (30) as the shortest song. Constants chosen on the `no lengths` scenario of `tests/e2e/real_records_eval.py` and on a 4 h, 12-side box set (5 tracks per side, 2.3-3.6 min, 0.2 s). More than `MAX_EVEN_CANDIDATES` in one span (over about 4 h with no side found) falls back to the count ladder; this guards the result, while `MAX_ALIGN_CANDIDATES` bounds the memory. A side of one track must still last `EVEN_MIN_TRACK_S`, else the same fallback. A pool with no strong gap at all (half the recording or more non-music, so the quiet floor is assumed under the noise and only weak spots are left) also falls back to the count ladder. A pause of 10 s or more inside a piece can pass for a side change when the real flip is shorter.
- **`refine_cuts`:** detection may use a permissive threshold; cuts are then widened over audio still above the user's configured threshold so quiet fades aren't clipped.
- **Music span:** lead-in/run-out trimmed; used for side suggestions and guided placement.

## Click detection & per-track strength

- **Detection** (`click_detection.py`): scan = what the remover would change. Music span (from the envelope) decoded in ~60 s chunks with 0.5 s margin each side (`plan_chunks`; events kept only in the chunk's owned span, so overlaps never duplicate), mono 44.1 kHz. One ffmpeg graph outputs `original - declicked(strength)` (residual) plus the original; impulses above `max(-50 dBFS, local RMS -20 dB, 3x local roughness)` merge within 20 ms into click times. Roughness (median |2nd difference|) is what keeps surface hiss / busy music from flooding results. Known limit: hard drum attacks that adeclick also treats as clicks are reported.
- **Cache/jobs:** `clicks_<strength>.json` in the session dir (atomic; invalidated if the preset string or `DETECTOR_VERSION` changes). One asyncio task per (file, strength) like the envelope; cancelled with the session. Frontend derives per-track counts from the file-wide times, draws the density strip canvas on the waveform wrapper, and re-scans when the panel strength changes.
- **Rate-aware strength:** above `DECLICK_MAX_RATE_FOR_STRONGER_HZ` (48 kHz) a Medium or Strong request runs as Light (`effective_declick`; `AudioProcessor.effective_declick_for(path, declick)` reads the rate from the cached `probe_info`, an unknown rate changes nothing). Every place that runs `adeclick` on a source goes through it so they agree: `extract_track`, `measure_ranges` / `measure_sources` (album gain, per-range overrides and each source's own rate), the A/B test (`_run_restoration_test`: processed chain, album-gain cache key, Removed render and the reply's `declick`) and the click scan (`_click_scan_strength`: the scan runs, caches as `clicks_<effective>.json` and reports `strength` = what it ran at, so a Strong scan at 96 kHz reuses the Light result). The reply keeps `requested` = what the panel sent, and the client compares the panel with `requested` (`clickScanMatchesPanel`; Off and Medium share one scan), never with `strength`, or a Strong request answered as Light would re-scan forever; the note and tooltip show the strength it was detected at.
- **Per-track override:** `track_boundaries[].declick` (optional; absent = panel setting). `extract_track` uses it per track; `measure_ranges` takes `(start, end[, declick])` and measures one seeked input per range in a `concat`, whatever the strengths (each mapped by the source's rate, `effective_declick_for`). The A/B test and `abSignature` use the chosen track's effective strength (override, else panel; the rate mapping above is applied server-side).

## Loudness

- **Rumble filter** (`highpass=f=15`), **hum removal**, **click & pop removal** (`adeclick`, strength presets chosen by measurement in `tests/test_declick_strength.py`) and **hiss reduction** are independent. No per-track loudnorm.
- **Hum removal:** cascade of 6 `bandreject` notches (Q=20) at f0..6·f0 (60 -> 360 Hz, 50 -> 300 Hz) after `aformat=dblp` (16-bit sources would otherwise round per stage). Q/harmonics chosen by `tests/test_hum_filter.py` (≥20 dB cut at ±0.2 % mains drift, bounded bass damage). A notch's phase leaks a ghost of the music into `original − processed`, so the A/B "Removed" render uses the zero-phase form (`hum_filter(f, zero_phase=True)`: forward + `areverse` pass; buffers what it filters, hence `AudioProcessor.render_removed_flac` renders it in 40 s chunks with 3 s context, memory bounded). The rumble high-pass has the same ghost, so Removed also uses `RUMBLE_FILTER_ZERO_PHASE` (2-pole `highpass=f=7.5:w=0.515` forward + reverse, whose squared response is within ~0.9 dB of `highpass=f=15` over 5-200 Hz; `tests/test_rumble_zero_phase.py`); export and the Processed render keep the normal filters. A rumble or hum cleanup is rendered chunked. The Audio processing panel and Settings show a caution note under Hum removal (`humNoteFreqs`).
- **Hiss reduction:** `afftdn` with the file's own noise profile (`silence_analysis.noise_profile`: white-equivalent level per afftdn custom band from the silent stretches; `nt=c:bn=…`, `nf` = noise + 6 dB), so `nr` (6/12/20 dB) means what it says on any record; without usable silence it falls back to `nr<=12 + tn=1` (noise tracking, erratic). `tests/test_hiss_reduction.py` has the measurements.
- **Hum/noise analysis** (`silence_analysis.py`): `silent_ranges` (envelope; floor-relative so loud hum still finds its gaps) -> bounded decode (native channels, ≤30 s) -> Welch spectrum -> `detect_hum` (lines at f0·k vs the neighbouring floor, ≥2 harmonics or one ≥12 dB; 300 Hz ignored) + `noise_profile`. Bass played in the music never enters the analysis.
- **Album gain** (optional): one gain targeting about -14 LUFS, capped by about -1 dBTP headroom (pure gain, no limiter; the ceiling is approximate: ebur128's summary has one decimal and the 16-bit dither follows the gain). Shared album jobs measure all participating recordings after their own cleanup chains; native per-recording peaks conservatively bound the combined measurement. Single export and A/B measure only their current recording. **Measurement cuts exactly as the export does:** `measure_ranges` and `measure_sources` read every range as one seeked input, a padded window plus `trim_filter` (`chain or "anull"`), as `extract_track` does with a gain on (plain `-ss`/`-t` only for an unprobeable source). Never `aselect` (kept only as a test reference): it keeps or drops whole decoder frames, so audio within ~30 ms past a cut leaked into the measurement (a quiet track followed by a loud one got the wrong gain) and ranges differed by a sample. `tests/test_measure_ranges.py` compares the rendered measurement graph with the exports sample for sample. The measurement runs the clean-up chain once more, so album gain with strong click removal roughly doubles that time.
- **ReplayGain 2.0** tags (default on): -18 LUFS reference; track and album gain/peak measured on the final files. A measurement failure skips the tags with a warning rather than failing the job. `pipeline.write_replaygain_paths` tags exactly the paths it is given (de-duplicated in order; two cuts on one position share a file; never a folder glob), the album peak is at least every track's peak, and its progress message names what happened ("album tags skipped (album loudness could not be measured)", "track tags missing for K of N files", "tags could not be written for K of N files"; several joined with "; "). Shared album jobs copy those `Warning:` messages into `AlbumJob.warnings` (de-duplicated: members repeat each other).
- **Warnings travel with the run:** `Warning:` progress messages are replaced by the next step within moments, so `on_progress` in `process_file_background` records each on `ProcessingRun.warnings` synchronously in the worker thread (before `mark_complete`, so a status poll never sees `complete` without them). The job JSON (`GET /api/process/{id}`, `/api/queue`) and the `progress` / `complete` / `error` broadcasts carry `warnings`, `run_id` (new per run) and `filename`; the broadcasts use `this_run()`, never the previous export's record that `session.last_run` still holds until `mark_processing`, while the polled job JSON reads `session.last_run`, so a poll right after a re-export starts may briefly show the previous run before the new one begins. The client toasts each distinct warning once per (file, `run_id`) as a sticky warning (`surfaceProgressWarning` / `surfaceJobWarnings`), for any file and named when it is not the open one, from live progress, completion, failure and polling; the record is dropped when a removal commits. Shared album jobs keep their warnings in the album card (`albumWarnings`), which already shows them persistently, and send none of these events, so they are not toasted twice. `saveExportDefault` never writes an `undefined` reply field into `config`.
- **A/B test renders (3 FLACs):** `rtorig_` (source), `rtproc_` (full chain incl. album gain), `rtdiff_` ("Removed" = original − (rumble + hum + declick + hiss; no gain/dither), via `audio_processor.removed_graph`: asplit/amerge/pan difference per channel, no gain/dither, 24-bit, cached under the clean-up chain only). Response adds `removed_url` (null when no clean-up filter is on), `removed_lufs`, `removed_peak_dbfs`. Frontend: Original | Processed | Removed switch (third hidden `<audio>`); Removed plays at unity with an optional +12 dB WebAudio GainNode (`_abBoostNodes` WeakMap, one MediaElementSource per element, created lazily in the play click; no WebAudio = checkbox hidden).
- **Click-removal measurements and extract timeout:** at 44.1 kHz (holds to 48 kHz) light/medium/strong remove ~88/96/98 % of the test clicks with transient damage 0.020/0.043/0.063; at 96 kHz medium and strong measure 0.94/0.166 and 0.93/0.247 (over the 0.15 bound, strong no better than medium; strong ~3.9x real time on a real record) while Light holds 0.85/0.056 (`tests/test_declick_strength.py::test_light_holds_up_at_96k`, `tests/declick_measure.py` takes `sr`). `extract_timeout_s(duration, rate)` = max(`EXTRACT_TIMEOUT_MIN_S` 600, duration x `EXTRACT_TIMEOUT_PER_AUDIO_S` 4.0 x max(1, rate / `EXTRACT_TIMEOUT_BASE_RATE_HZ` 48000)); the old fixed 600 s killed a long Strong cut on a slow machine. `tests/test_declick_high_rate.py` covers every call site.
- One shared filter-chain builder (`build_export_filters(rumble, declick, gain_db, dither_to_16, hum, hiss, noise)`, order `aformat=sample_fmts=dblp` (`PROCESSING_FORMAT`, first whenever any filter is on, so no filter runs in 16-bit integers (all in double; `volume` converts to float itself): `highpass` accepts s16p, and a rumble-only chain stayed in 16-bit integers, making the dither a byte-identical repack and the low 8 bits of a 24-bit export empty; the hum and zero-phase chains carry their own only standalone, it is stripped when they join; unfiltered cuts get no chain and stay bit-exact) -> rumble -> hum notch -> declick -> hiss reduction -> volume -> dither; declick before denoise so the denoiser never smears clicks) feeds export, album-gain measurement and the A/B test. Cache keys include the full chain string, so a changed noise profile re-renders.

---

## Testing

**No Discogs API calls during development — ever.** Tests and verification run offline with Discogs faked/seeded; never read `config/settings.json` or copy a token.

```bash
# Backend (build the image once: see .claude/skills/verify/SKILL.md)
docker run --rm --network none -e PYTHONDONTWRITEBYTECODE=1 -v "$PWD:/src:ro" \
  --tmpfs /src/config --tmpfs /tmp -w /src vinylflow-test python -m pytest -q -p no:cacheprovider -n auto
# Frontend logic (Node only, no deps)
node --check backend/static/app.js && node tests/frontend/run.js
```

`--network none` plus the tmpfs over `config/` guarantees no network and hides the real token. Never touch the user's own `vinylflow` container. Frontend tests load `app.js` with fake waveform/`fetch`; visual layout still needs a manual look in the app.

---

## Python Dependencies (key ones)

```
fastapi>=0.115.3, uvicorn[standard]   # API server (Starlette >= 0.40: Range in FileResponse)
pywebview                    # Desktop window
mutagen                      # Audio tagging
discogs-client               # Discogs API
requests, certifi            # HTTP + SSL
pillow                       # Cover art processing
numpy                        # Waveform peak generation
python-dotenv                # .env parsing
python-multipart             # File upload parsing
aiofiles                     # Async file I/O
websockets                   # WebSocket support
```
