// The Settings dialog fits a short window: it scrolls inside and Save stays visible.
// Expect (viewport 1280x700): the panel is no taller than the window, scrolls inside (content taller than the
// panel), never sideways, and Save is fully visible both when opened and after scrolling to the end; no console error.
import { launch, outputDir, expect } from './bidi.mjs';
import { APP, APP_URL, waitFor, problems } from './app.mjs';
const OUT = outputDir();
let b;
const PANEL = `[...document.querySelectorAll('h2')].find(h => h.textContent.trim() === 'Settings').parentElement`;
try {
  b = await launch(OUT);
  await b.send('browsingContext.setViewport', { context: b.context, viewport: { width: 1280, height: 700 } });
  await b.goto(APP_URL);
  await waitFor(b, () => b.eval(`return JSON.stringify(!!window.Alpine && !!document.querySelector('[x-data]'));`), ok => ok, 'the app');
  await b.eval(`${APP} a.showSettings = true; return '1';`);
  const measure = () => b.eval(`const panel = ${PANEL};
    const save = [...panel.querySelectorAll('button')].find(x => x.textContent.trim() === 'Save').getBoundingClientRect();
    return JSON.stringify({ windowH: innerHeight, panelH: Math.round(panel.getBoundingClientRect().height), contentH: panel.scrollHeight,
      scrollable: panel.scrollHeight > panel.clientHeight, sideways: panel.scrollWidth > panel.clientWidth, saveVisible: save.bottom <= innerHeight && save.top >= 0,
      scrollTop: Math.round(panel.scrollTop), maxScroll: panel.scrollHeight - panel.clientHeight });`);
  let m = await waitFor(b, measure, m => m.panelH > 0, 'the open Settings dialog');
  console.log('opened      :', JSON.stringify(m));
  expect(m.panelH <= m.windowH, `the panel fits the ${m.windowH} px window (${m.panelH})`);
  expect(m.scrollable, `the content (${m.contentH}) is taller than the panel, so it scrolls inside`);
  expect(!m.sideways, 'the panel does not scroll sideways');
  expect(m.saveVisible, 'Save is visible when opened');
  await b.eval(`${PANEL}.scrollTop = 99999; return '1';`);
  m = await waitFor(b, measure, m => m.scrollTop > 0 && m.scrollTop >= m.maxScroll - 1, 'the panel scrolled to its end');
  console.log('scrolled end:', JSON.stringify(m));
  expect(m.saveVisible, 'Save is still visible at the end of the scroll');
  expect(!m.sideways, 'no sideways scroll after scrolling');
  await b.shot(`${OUT}/settings-scrolled.png`, 'viewport');
  expect(problems(b.logs).length === 0, `no console errors: ${problems(b.logs).join(' | ')}`);
  console.log('PASS');
} catch (e) { console.log('FAIL', e.message); process.exitCode = 1; }
finally { if (b) await b.close(); }
