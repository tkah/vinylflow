// Dragging a track wider than the view from its middle: the view follows the edge the track is
// moving towards (start when dragging left, end when dragging right) and never flips between them.
// Expect, for a drag left and a drag right: the region moves in the dragged direction, the leading edge stays
// inside the view and keeps the same screen position within a few pixels after the first move, and the view's
// scroll never jumps by more than a fraction of its width in one step; no console error.
import { launch, outputDir, expect } from './bidi.mjs';
import { APP, waitFor, importAll, problems } from './app.mjs';
const OUT = outputDir();
let b;
const DRAG_ZOOM_PX_PER_S = 120;     // makes the 40 s track wider than the 1400 px view
const MAX_JUMP_FRACTION = 0.05;     // of the view width; a flip between the two edges would be about the view width (measured: 6 px)
const MAX_EDGE_DRIFT_PX = 20;       // measured: 0
const drag = dx => b.eval(`${APP} a.currentZoom = ${DRAG_ZOOM_PX_PER_S}; a.waveform.zoom(${DRAG_ZOOM_PX_PER_S}); const sc = a.waveform.getWrapper().parentElement;
    sc.scrollLeft = 62 * ${DRAG_ZOOM_PX_PER_S} - sc.clientWidth / 2; await new Promise(r => setTimeout(r, 300));
    const region = a.waveformRegions.getRegions().find(r => r.id === 'track-2');
    const el = region.element, rect = sc.getBoundingClientRect(), y = rect.top + rect.height / 2;
    let x = rect.left + rect.width / 2;
    const pps = sc.scrollWidth / a.waveform.getDuration();
    const fire = (type, cx) => (type === 'pointerdown' ? el : document).dispatchEvent(new PointerEvent(type,
      { bubbles: true, composed: true, clientX: cx, clientY: y, pointerId: 1, button: 0, buttons: 1, isPrimary: true }));
    const edgeX = () => Math.round((${dx} < 0 ? region.start : region.end) * pps - sc.scrollLeft);
    const before = region.start, scrolls = [], edges = [];
    fire('pointerdown', x);
    for (let i = 0; i < 12; i++) { x += ${dx}; fire('pointermove', x); await new Promise(r => setTimeout(r, 30));
      scrolls.push(Math.round(sc.scrollLeft)); edges.push(edgeX()); }
    fire('pointerup', x); await new Promise(r => setTimeout(r, 200));
    const after = scrolls.slice(1).map((s, i) => Math.abs(s - scrolls[i]));
    return JSON.stringify({ dir: ${dx} < 0 ? 'left' : 'right', view: sc.clientWidth, leadingEdgeOnScreen: edges,
      maxJumpAfterFirstMove: Math.max(...after), moved: +(region.start - before).toFixed(2) });`);
function checkDrag(result) {
  const { dir, view, leadingEdgeOnScreen: edges, maxJumpAfterFirstMove, moved } = result;
  expect(dir === 'left' ? moved < 0 : moved > 0, `the region moved ${dir} (${moved} s)`);
  expect(edges.every(edge => edge >= 0 && edge <= view), `the leading edge stays inside the ${view} px view (${edges.join(', ')})`);
  const settled = edges.slice(1);
  expect(Math.max(...settled) - Math.min(...settled) <= MAX_EDGE_DRIFT_PX,
    `the leading edge keeps its screen position after the first move (${settled.join(', ')})`);
  expect(maxJumpAfterFirstMove <= view * MAX_JUMP_FRACTION, `the view never jumps (max step ${maxJumpAfterFirstMove} px of ${view})`);
}
try {
  b = await launch(OUT);
  await importAll(b);
  await waitFor(b, () => b.eval(`${APP} return JSON.stringify(a.searchResults.length >= 2);`), ok => ok, 'search results');
  await b.eval(`${APP} await a.chooseResult(a.searchResults.find(r => r.title === 'Right Pressing')); return '1';`);
  await waitFor(b, () => b.eval(`${APP} return JSON.stringify(!!a.waveform && !a.waveformLoading && !a.analyzing && a.waveformRegions.getRegions().length >= 3);`), ok => ok, 'the waveform');
  const left = await drag(-6);
  console.log(JSON.stringify(left));
  checkDrag(left);
  const right = await drag(6);
  console.log(JSON.stringify(right));
  checkDrag(right);
  await b.shot(`${OUT}/drag-right.png`, 'viewport');
  expect(problems(b.logs).length === 0, `no console errors: ${problems(b.logs).join(' | ')}`);
  console.log('PASS');
} catch (e) { console.log('FAIL', e.message); process.exitCode = 1; }
finally { if (b) await b.close(); }
