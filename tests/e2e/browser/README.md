# Real-browser checks (headless Firefox, offline backend)

Each script runs the real app in headless Firefox (WebDriver BiDi over Node's built-in WebSocket;
no npm packages) against the real backend, which runs in a `--network none` container. Discogs is
faked (`server.py` seeds three releases, one with an index track, and stubs search) and the config dir is a tmpfs, so no real
token is read and nothing reaches Discogs. Firefox runs with a throwaway profile; the app it loads
talks only to 127.0.0.1, but Firefox itself may contact Mozilla's services as it does in normal use.
Needs Docker, Node ≥ 22 and Firefox on the host (macOS path by default; elsewhere set
`FIREFOX=/path/to/firefox`).

The container has no network, so `proxy.mjs` listens on `127.0.0.1:8765` and bridges each
browser connection into it with `docker exec -i … python /b/pipe.py`.

```bash
cd <repo>
mkdir -p config                                  # mount point for the tmpfs below (not in git)
docker build -q -t vinylflow-browser-check .   # the app image; the working tree is mounted into it at /src
OUT=$(mktemp -d)                                 # screenshots + throwaway Firefox profile (vinylflow-firefox-profile/)
mkdir -p "$OUT/incoming/Album"
# A 126 s test recording: three tones (40 s each) with 3 s silences between them
docker run --rm --network none -v "$OUT/incoming/Album:/out" vinylflow-browser-check \
  ffmpeg -loglevel error -y -f lavfi -i "sine=frequency=440:duration=40" -f lavfi -i "anullsrc=r=44100:cl=mono:d=3" \
  -f lavfi -i "sine=frequency=660:duration=40" -f lavfi -i "anullsrc=r=44100:cl=mono:d=3" \
  -f lavfi -i "sine=frequency=880:duration=40" \
  -filter_complex "[0][1][2][3][4]concat=n=5:v=0:a=1[out]" -map "[out]" -ar 44100 -ac 2 \
  -c:a pcm_s16le "/out/Test Record - Side A.wav"
docker run --rm -d --name vinylflow-browser --network none -e PYTHONDONTWRITEBYTECODE=1 \
  -e DISCOGS_USER_TOKEN=offline-fake -v "$PWD:/src:ro" -v "$OUT/incoming:/import:ro" \
  -v "$PWD/tests/e2e/browser:/b:ro" --tmpfs /src/config --tmpfs /tmp \
  -e VINYLFLOW_UPLOAD_DIR=/tmp/uploads -e DEFAULT_OUTPUT_DIR=/tmp/output -e VINYLFLOW_IMPORT_DIR=/import \
  -e VINYLFLOW_CONFIG_DIR=/tmp/config -w /src vinylflow-browser-check python /b/server.py
node tests/e2e/browser/proxy.mjs & PROXY=$!                 # 127.0.0.1:8765
node tests/e2e/browser/change_release_snap.mjs "$OUT"; echo "exit $?"
node tests/e2e/browser/release_by_id.mjs "$OUT"; echo "exit $?"
kill $PROXY; docker rm -f vinylflow-browser
rm -rf "$OUT"                                    # when you no longer need the screenshots
```

A script imports the recording from the import folder (it waits until the server lists the file as
stable, a few seconds after it was written), drives the app, prints its state per step, writes
screenshots to `$OUT`, ends with `PASS` or `FAIL <reason>`, and exits 1 on failure.

- `change_release_snap.mjs`: pick a release → hand-edit a cut → Change release → pick another →
  Snap to Discogs. Expects the ask-first banner before Snap, then 3 track regions, 2 dashed markers
  where the second release's lengths put them, the "Placed 3 tracks" notice, no player notice and
  no console error.
- `release_by_id.mjs`: the exact-pressing field. A master link is explained and selects nothing; a
  release link selects that release and places 3 tracks.

- `unfold_index.mjs`: an index track (suite) over A2-A3. Expects 2 regions folded, 3 after "Split into
  parts" (mapping labels "Suite In Two Movements: I. Allegro" / "...: II. Adagio"), bare part titles
  once "Prefix part titles with the work title" is unticked, and 2 regions again after "Keep as one track".
- `custom_track.mjs`: split a track, name the extra one with "Custom track…", rename another. Expects
  4 regions, the form prefilled with position A4, no cut moved and no re-detection, no export problem, and
  `custom_tracks` of the export request holding "Hidden Gem" and "Second Song (Remastered)".
- `layout_check.mjs`: the footer sits at the bottom of the empty page (no page scroll); the waveform
  scrollbar is hidden when fitted, shown when zoomed, a press near its right end moves the view there, a
  thumb drag returns it; Cmd/Ctrl + wheel and pinch zoom around the pointer (time under it stays put),
  a plain wheel does neither zoom nor prevent the event; zoomed all the way out hides the scrollbar.
- `region_drag.mjs`: drag a region wider than the view from its middle, left then right. Expects the
  region to move that way and the leading edge to keep its screen position (the view never flips between
  the two edges).
- `settings_scroll.mjs`: Settings in a 1280x700 window. Expects the dialog to fit the window and scroll
  inside (not sideways), with Save visible when opened and at the end of the scroll.
- `track_length.mjs`: type `0:35` into the first Length field. Expects the end at 35 s with the regions
  following and the next track left across a real gap; with track 2 touching, `0:30` moves track 2's
  start along to 30 s; the table header cells sit over the row columns.

They call the app's own methods (`Alpine.$data(…)`) rather than clicking every control, so they
check the app's behaviour and rendering, not every click handler. Copy one for another flow:
`bidi.mjs` has `launch`, `goto`, `eval` (runs in the page), `shot` (full-page PNG), the console
`logs` and `expect`; `app.mjs` has `APP` (page prefix that defines `a`, the app state), `waitFor`
and `importAll`. Alpine updates the DOM asynchronously: wait for the state you need before a
screenshot. Settings: `FIREFOX`, `BIDI_PORT` (Firefox's debug port, default 9222; run one script at a
time per port), `PROXY_PORT` (default 8765, read by `proxy.mjs` and the scripts) and `CONTAINER` for
`proxy.mjs` (default `vinylflow-browser`). Nothing here runs in CI; the Node logic tests in
`tests/frontend/` do.
