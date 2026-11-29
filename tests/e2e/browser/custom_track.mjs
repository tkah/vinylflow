// Custom track + rename: split a third pressing track in two, name the extra split with "Custom track...",
// rename another track, then read the export request body.
// Expect: 3 regions -> 4 after the split; the form is prefilled with a position; after adding and renaming no cut
// moves and no re-detection runs (still 4 regions, same cuts); the export request carries the custom track
// ("Hidden Gem") and the rename ("Second Song (Remastered)") in `custom_tracks`; no console error.
import { launch, outputDir, expect } from './bidi.mjs';
import { APP, waitFor, importAll, problems } from './app.mjs';
const OUT = outputDir();
let b;
const state = () => b.eval(`${APP} const r = a.waveformRegions ? a.waveformRegions.getRegions() : [];
  return JSON.stringify({ release: a.selectedRelease?.title || null, positions: (a.selectedRelease?.tracks || []).map(t => t.position),
    regions: r.filter(x => String(x.id).startsWith('track-')).length, loading: a.waveformLoading, analyzing: a.analyzing,
    results: a.searchResults.length, mapping: a.customMapping, cuts: a.detectedTracks.map(t => [t.start, t.end].map(x => +x.toFixed(1))),
    problem: a.exportProblem(a.currentFile, a.currentWorkspaceState(false)) });`);
const settled = s => !s.loading && !s.analyzing;
const type = (testid, text) => b.eval(`const el = document.querySelector('[data-testid=${testid}]:not([style*="display: none"])'); el.value = ${JSON.stringify(text)}; el.dispatchEvent(new Event('input', { bubbles: true })); return '1';`);
const submitForm = () => b.eval(`const f = [...document.querySelectorAll('[data-testid=track-form]')].find(f => getComputedStyle(f).display !== 'none'); f.requestSubmit(); return '1';`);
try {
  b = await launch(OUT);
  await importAll(b);
  await waitFor(b, state, s => s.results >= 3, 'search results');
  await b.eval(`${APP} await a.chooseResult(a.searchResults.find(r => r.title === 'Right Pressing')); return '1';`);
  let s = await waitFor(b, state, s => s.regions === 3 && settled(s), '3 regions');
  console.log('1 right pressing', JSON.stringify(s));
  // Split the third track in two, as a right-click "Split here" does.
  await b.eval(`${APP} const t = a.detectedTracks[2]; a.contextMenu.time = (t.start + t.end) / 2; a.splitAtContextMenu(); return '1';`);
  s = await waitFor(b, state, s => s.regions === 4 && settled(s), '4 regions after the split');
  console.log('2 split (4th has no track)', JSON.stringify(s));
  const cuts = JSON.stringify(s.cuts);
  // Choose "Custom track..." on row 4 through the real <select>.
  await b.eval(`const sel = [...document.querySelectorAll('select')].filter(el => el.querySelector('option[value=custom]'))[3]; sel.value = 'custom'; sel.dispatchEvent(new Event('change', { bubbles: true })); return '1';`);
  const prefill = await waitFor(b, () => b.eval(`return JSON.stringify(document.querySelector('[data-testid=track-form-position]:not([disabled])')?.value ?? null);`),
    v => v !== null, 'the custom-track form');
  console.log('3 form position prefill', JSON.stringify(prefill));
  expect(prefill !== '', 'the form position is prefilled');
  const activeId = () => b.eval(`return JSON.stringify(document.activeElement?.id || '');`);
  await waitFor(b, activeId, id => id === 'tf-pos-3', 'the add form to focus its position field', 3000);
  const buttonBorders = await b.eval(`return JSON.stringify([...document.querySelectorAll('[data-testid=track-form] .track-form-btn')].filter(el => el.offsetParent).map(el => getComputedStyle(el).borderTopWidth));`);
  expect(buttonBorders.length >= 1 && buttonBorders.every(width => width === '1px'), `the form's secondary buttons have a visible border (${buttonBorders})`);
  await type('track-form-title', 'Hidden Gem');
  await b.shot(`${OUT}/ct-1-form.png`);
  await submitForm();
  await waitFor(b, () => b.eval(`${APP} return JSON.stringify(a.selectedRelease.tracks.filter(t => t.custom).map(t => t.title));`),
    titles => titles.includes('Hidden Gem'), 'the custom track in the release');
  // Rename the second track through its Rename button.
  await b.eval(`document.querySelectorAll('[data-testid=rename-track]')[1].click(); return '1';`);
  await waitFor(b, () => b.eval(`${APP} return JSON.stringify(!!a.trackForm && getComputedStyle(document.querySelectorAll('[data-testid=track-form]')[a.trackForm.idx]).display !== 'none');`),
    ok => ok, 'the rename form');
  await waitFor(b, activeId, id => id === 'tf-title-1', 'the rename form to focus its title field', 3000);
  await type('track-form-title', 'Second Song (Remastered)');
  await submitForm();
  await waitFor(b, () => b.eval(`${APP} return JSON.stringify(a.selectedRelease.tracks.filter(t => t.renamed || t.custom).map(t => t.title));`),
    titles => titles.includes('Second Song (Remastered)'), 'the renamed track');
  s = await waitFor(b, state, settled, 'the table settled');
  expect(await waitFor(b, activeId, id => id !== '', 'focus back on the row') === 'rename-track-1', 'Save returns the focus to the Rename button');
  console.log('4 after add + rename', JSON.stringify(s));
  expect(s.regions === 4, `still 4 regions, no re-detection (${s.regions})`);
  expect(s.problem === '' && JSON.stringify(s.mapping) === '[0,1,2,3]', `the export has no problem and every row maps to its own position (${s.problem} ${JSON.stringify(s.mapping)})`);
  expect(JSON.stringify(s.cuts) === cuts, `no cut moved (${cuts} -> ${JSON.stringify(s.cuts)})`);
  await b.eval(`document.querySelector('.track-grid').scrollIntoView(); return '1';`); await b.sleep(400);
  await b.shot(`${OUT}/ct-2-table.png`);
  const request = await b.eval(`${APP} return JSON.stringify(a.buildExportRequest(a.currentFileId));`);
  console.log('5 export request custom_tracks', JSON.stringify(request.custom_tracks));
  const titles = (request.custom_tracks || []).map(t => t.title);
  expect(titles.includes('Hidden Gem'), `custom_tracks carries "Hidden Gem" (${titles.join(' | ')})`);
  expect(titles.includes('Second Song (Remastered)'), `custom_tracks carries the rename (${titles.join(' | ')})`);
  expect((request.custom_tracks || []).every(t => t.position && t.title), 'every custom track has a position and a title');
  expect(problems(b.logs).length === 0, `no console errors: ${problems(b.logs).join(' | ')}`);
  console.log('PASS');
} catch (e) { console.log('FAIL', e.message); process.exitCode = 1; }
finally { if (b) await b.close(); }
