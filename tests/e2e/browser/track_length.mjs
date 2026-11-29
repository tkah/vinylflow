// Typing a length into the track table moves the end (and the touching next start) and the regions follow.
// Expect: typing 0:35 into the first Length field moves track 1's end from 40 to 35 and the field reads 0:35; the
// next track starts 2.2 s later (a real gap), so it stays put; the waveform regions equal the table. Once track 2
// is made to touch track 1 (35 s), typing 0:30 moves the end to 30 and track 2's start follows to 30 (no audio
// left in no file). The header cells sit over the row's columns (x offsets within a pixel); no console error.
import { launch, outputDir, expect } from './bidi.mjs';
import { APP, waitFor, importAll, problems } from './app.mjs';
const OUT = outputDir();
let b;
const state = () => b.eval(`${APP} const r = a.waveformRegions.getRegions().filter(x => String(x.id).startsWith('track-'));
  return JSON.stringify({ tracks: a.detectedTracks.map(t => [+t.start.toFixed(1), +t.end.toFixed(1)]),
    regions: r.map(x => [+x.start.toFixed(1), +x.end.toFixed(1)]),
    field: document.querySelector('input[aria-label="Track length"]').value });`);
// Type into the first Length field like a user: set value, fire change
const typeLength = text => b.eval(`const f = document.querySelector('input[aria-label="Track length"]'); f.focus(); f.value = ${JSON.stringify(text)};
  f.dispatchEvent(new Event('change', { bubbles: true })); f.blur(); return '1';`);
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
try {
  b = await launch(OUT);
  await importAll(b);
  await waitFor(b, () => b.eval(`${APP} return JSON.stringify(a.searchResults.length >= 2);`), ok => ok, 'search results');
  await b.eval(`${APP} await a.chooseResult(a.searchResults.find(r => r.title === 'Right Pressing')); return '1';`);
  await waitFor(b, () => b.eval(`${APP} return JSON.stringify(!!a.waveform && !a.waveformLoading && !a.analyzing && a.waveformRegions.getRegions().length >= 3);`), ok => ok, 'the waveform');
  let s = await waitFor(b, state, s => s.tracks.length === 3 && s.field === '0:40', 'the detected tracks');
  console.log('before :', JSON.stringify(s));
  expect(same(s.tracks[0], [0, 40]) && same(s.tracks[1], [42.2, 83]), 'detection placed the tracks at the silences');
  await typeLength('0:35');
  s = await waitFor(b, state, s => s.tracks[0][1] === 35, 'the end moved to 35');
  console.log('typed 0:35:', JSON.stringify(s));
  expect(s.field === '0:35', `the field reads 0:35 (${s.field})`);
  expect(same(s.tracks[1], [42.2, 83]), `the next track stays put across a real gap (${s.tracks[1]})`);
  expect(same(s.regions, s.tracks), 'the waveform regions equal the table');
  // Header cells must sit over their columns (each row is its own grid)
  const offsets = await b.eval(`const head = document.querySelector('.track-grid.font-semibold');
    const row = [...document.querySelectorAll('.track-grid.text-sm')][0];
    return JSON.stringify([...head.children].map((h, i) => Math.round(h.getBoundingClientRect().left - row.children[i].getBoundingClientRect().left)));`);
  console.log('header vs first row x offsets:', JSON.stringify(offsets));
  expect(offsets.length > 0 && offsets.every(offset => Math.abs(offset) <= 1), `the header cells sit over the row's columns (${offsets})`);
  await b.eval(`document.querySelector('input[aria-label="Track length"]').scrollIntoView({ block: 'center' }); return '1';`); await b.sleep(300);
  await b.shot(`${OUT}/length-typed.png`, 'viewport');
  // Make track 2 touch track 1, then shorten track 1: the touching start follows the new end.
  await b.eval(`${APP} a.applyTypedBounds(1, 'start', '35'); return '1';`);
  s = await waitFor(b, state, s => s.tracks[1][0] === 35 && s.regions[1][0] === 35, 'track 2 touching track 1');
  await typeLength('0:30');
  s = await waitFor(b, state, s => s.tracks[0][1] === 30, 'the end moved to 30');
  console.log('typed 0:30 (touching):', JSON.stringify(s));
  expect(s.tracks[1][0] === 30 && s.tracks[1][1] === 83, `the touching next track starts at the new end and keeps its end (${s.tracks[1]})`);
  expect(same(s.regions, s.tracks), 'the waveform regions equal the table after the touching move');
  expect(problems(b.logs).length === 0, `no console errors: ${problems(b.logs).join(' | ')}`);
  console.log('PASS');
} catch (e) { console.log('FAIL', e.message); process.exitCode = 1; }
finally { if (b) await b.close(); }
