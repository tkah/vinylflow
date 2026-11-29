// Footer stays at the bottom of a short page; the waveform scrollbar appears when zoomed and scrolls it.
// Expect: on the empty page the footer's bottom is at the window bottom (page not taller than the window); with a
// fitted waveform the scrollbar is hidden; zoomed in it is shown with a partial view; a press near its right end
// moves the view right; dragging the thumb left returns to the start; Cmd/Ctrl + wheel and pinch zoom around the
// pointer (the time under it stays put, the default is prevented); a plain wheel does not zoom and is not prevented;
// zooming all the way out hides the scrollbar again; no console error.
import { launch, outputDir, expect } from './bidi.mjs';
import { APP, APP_URL, waitFor, importAll, problems } from './app.mjs';
const OUT = outputDir();
let b;
const TOLERANCE_PX = 2;
try {
  b = await launch(OUT);
  await b.goto(APP_URL);
  await waitFor(b, () => b.eval(`return JSON.stringify(!!window.Alpine && !!document.querySelector('footer'));`), ok => ok, 'the app');
  const empty = await b.eval(`const f = document.querySelector('footer').getBoundingClientRect();
    return JSON.stringify({ footerBottom: Math.round(f.bottom), windowHeight: innerHeight, pageHeight: document.documentElement.scrollHeight });`);
  console.log('empty page footer:', JSON.stringify(empty));
  await b.shot(`${OUT}/layout-1-empty.png`, 'viewport');
  expect(Math.abs(empty.footerBottom - empty.windowHeight) <= TOLERANCE_PX, `the footer sits at the window bottom (${empty.footerBottom} vs ${empty.windowHeight})`);
  expect(empty.pageHeight <= empty.windowHeight + TOLERANCE_PX, `the empty page does not scroll (${empty.pageHeight} vs ${empty.windowHeight})`);
  // importAll navigates again: let this page's own startup requests finish first, or a fetch aborted by
  // the navigation is logged as a console error. A finished request has a resource-timing entry.
  const STARTUP_REQUESTS = ['/api/status', '/api/import', '/api/queue'];
  await waitFor(b, () => b.eval(`${APP} const done = performance.getEntriesByType('resource').map(e => new URL(e.name).pathname);
    return JSON.stringify(!!a.importInfo && ${JSON.stringify(STARTUP_REQUESTS)}.every(p => done.includes(p)));`), ok => ok, 'the page startup requests');
  await importAll(b);
  await waitFor(b, () => b.eval(`${APP} return JSON.stringify(a.searchResults.length >= 2);`), ok => ok, 'search results');
  await b.eval(`${APP} await a.chooseResult(a.searchResults.find(r => r.title === 'Right Pressing')); return '1';`);
  await waitFor(b, () => b.eval(`${APP} return JSON.stringify(!!a.waveform && !a.waveformLoading && !a.analyzing && a.waveformRegions.getRegions().length >= 3);`), ok => ok, 'the waveform');
  const bar = () => b.eval(`${APP} const el = document.querySelector('[data-testid=wave-scrollbar]');
    return JSON.stringify({ visible: getComputedStyle(el).display !== 'none', start: a.waveView.start, end: a.waveView.end, zoom: a.currentZoom });`);
  const afterBar = (label, cond) => waitFor(b, bar, cond, label);
  let s = await afterBar('the fitted scrollbar', v => !v.visible);
  console.log('fit to width:', JSON.stringify(s));
  expect(!s.visible, 'the scrollbar is hidden while the waveform fits');
  for (let i = 0; i < 4; i++) { await b.eval(`${APP} a.zoomIn(); return '1';`); await b.sleep(200); }
  s = await afterBar('the zoomed scrollbar', v => v.visible);
  console.log('zoomed in:', JSON.stringify(s));
  expect(s.visible && s.end - s.start < 0.9, `zoomed in the scrollbar shows a partial view (${s.start.toFixed(3)}-${s.end.toFixed(3)})`);
  const startView = s.start;
  // Press the track near its right end: the view jumps there
  await b.eval(`const el = document.querySelector('[data-testid=wave-scrollbar]'); const r = el.getBoundingClientRect();
    el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: r.left + r.width * 0.9, clientY: r.top + 5, pointerId: 1, button: 0 }));
    el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 })); return '1';`);
  s = await afterBar('the view moved right', v => v.start > startView + 0.1);
  console.log('after track press at 90%:', JSON.stringify(s));
  expect(s.end > 0.9, `a press near the right end brings the end into view (${s.end.toFixed(3)})`);
  // Drag the thumb back to the start
  await b.eval(`${APP} const el = document.querySelector('[data-testid=wave-scrollbar]'); const r = el.getBoundingClientRect();
    const x0 = r.left + r.width * (a.waveView.start + a.waveView.end) / 2;
    el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: x0, clientY: r.top + 5, pointerId: 1, button: 0 }));
    el.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: r.left - 50, clientY: r.top + 5, pointerId: 1 }));
    el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 })); return '1';`);
  s = await afterBar('the view back at the start', v => v.start < 0.01);
  console.log('after dragging thumb left:', JSON.stringify(s));
  expect(s.start < 0.01, `dragging the thumb left returns to the start (${s.start.toFixed(3)})`);
  // Wheel zoom: Cmd/Ctrl + wheel zooms around the pointer; a plain wheel is left to the page.
  const wheel = (mods, dy) => b.eval(`${APP} const c = document.getElementById('waveform'); const sc = a.waveform.getWrapper().parentElement;
    const r = sc.getBoundingClientRect(), x = r.width * 0.3, before = (sc.scrollLeft + x) / (sc.scrollWidth / a.waveform.getDuration());
    const zoomBefore = a.currentZoom;
    const ev = new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: r.left + x, clientY: r.top + 50, deltaY: ${dy}, ...${JSON.stringify(mods)} });
    c.dispatchEvent(ev);
    const after = (sc.scrollLeft + x) / (sc.scrollWidth / a.waveform.getDuration());
    return JSON.stringify({ zoomBefore, zoom: a.currentZoom, prevented: ev.defaultPrevented, timeUnderPointer: [+before.toFixed(2), +after.toFixed(2)] });`);
  const near = w => Math.abs(w.timeUnderPointer[0] - w.timeUnderPointer[1]) <= 0.5;
  let w = await wheel({ metaKey: true }, -300);
  console.log('cmd+wheel in :', JSON.stringify(w));
  expect(w.zoom > w.zoomBefore && w.prevented && near(w), 'Cmd + wheel up zooms in around the pointer and is prevented');
  w = await wheel({ ctrlKey: true }, -40);
  console.log('pinch (ctrl) :', JSON.stringify(w));
  expect(w.zoom > w.zoomBefore && w.prevented && near(w), 'a pinch (Ctrl + wheel) zooms in around the pointer');
  w = await wheel({ metaKey: true }, 200);
  console.log('cmd+wheel out:', JSON.stringify(w));
  expect(w.zoom < w.zoomBefore && w.prevented && near(w), 'Cmd + wheel down zooms out around the pointer');
  w = await wheel({}, -300);
  console.log('plain wheel  :', JSON.stringify(w));
  expect(w.zoom === w.zoomBefore && !w.prevented, 'a plain wheel neither zooms nor is prevented');
  for (let i = 0; i < 20; i++) await wheel({ metaKey: true }, 400);
  s = await afterBar('zoomed all the way out', v => !v.visible);
  console.log('all the way out:', JSON.stringify(s));
  expect(!s.visible, 'zoomed all the way out the scrollbar is hidden again');
  await b.eval(`document.getElementById('waveform').scrollIntoView({ block: 'center' }); return '1';`); await b.sleep(300);
  await b.shot(`${OUT}/layout-2-zoomed.png`, 'viewport');
  expect(problems(b.logs).length === 0, `no console errors: ${problems(b.logs).join(' | ')}`);
  console.log('PASS');
} catch (e) { console.log('FAIL', e.message); process.exitCode = 1; }
finally { if (b) await b.close(); }
