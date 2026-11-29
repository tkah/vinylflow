// Unfold an index track (suite / classical work) into its parts and back: tracks, targets,
// re-detection or banner, mapping reset, workspace round-trip, export positions, Undo.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'backend', 'static', 'app.js'), 'utf8');
const vinylApp = new Function(src + ';return vinylApp;')();

const WORK = "Symphony No. 9 In E Minor, Op. 95 'From The New World'";
const movements = [['A1', 'I. Adagio', '9:30'], ['A2', 'II. Largo', '11:40'], ['B1', 'III. Scherzo', '8:10'], ['B2', 'IV. Allegro', '11:20']]
    .map(([position, title, duration]) => ({ position, title, duration }));
const mkRelease = () => ({ id: 424244, artist: 'Dvorak', title: 'New World', tracks: [
    { position: 'A1', title: 'Prelude', duration: '2:00' },
    { position: 'A2', title: WORK, duration: '40:40', parts: movements.map(m => ({ ...m })) },
    { position: 'B3', title: 'Encore', duration: '3:00' }] });

function mk() {
    const a = vinylApp();
    a.$nextTick = async () => {};
    a.currentFileId = 'f1';
    a.uploadedFiles = [{ id: 'f1', filename: 'one.wav' }];
    a.currentFile = a.uploadedFiles[0];
    a.selectedRelease = mkRelease();
    a.selectedSides = ['A', 'B'];
    a.detectedTracks = [1, 2, 3].map(n => ({ number: n, start: n * 10, end: n * 10 + 9, ignored: false }));
    a.refreshRegionLabels = () => {};
    a.redetects = 0;
    a.redetectForTargets = () => { a.redetects++; return Promise.resolve(true); };
    return a;
}
const click = a => a.runToastAction(a.toasts[a.toasts.length - 1].id);
const positions = a => a.selectedRelease.tracks.map(t => t.position);

// ---- the listing ----
let a = mk();
assert.deepStrictEqual(a.indexTracks.map(e => [e.title, e.range, e.unfolded, e.umbrella.parts.length]), [[WORK, 'A1–B2', false, 4]]);
assert.strictEqual(a.targetTracks.length, 3);

// ---- unfold: parts replace the umbrella, side chips and targets follow ----
a.setIndexUnfolded(a.indexTracks[0], true);
assert.deepStrictEqual(positions(a), ['A1', 'A1', 'A2', 'B1', 'B2', 'B3']);
assert.deepStrictEqual(a.selectedRelease.tracks.slice(1, 5).map(t => t.title), movements.map(m => m.title));
assert.strictEqual(a.selectedRelease.tracks[2].duration, '11:40', 'parts carry their own length');
assert.deepStrictEqual(a.sideChips.map(g => [g.side, g.tracks.length]), [['A', 3], ['B', 3]]);
assert.strictEqual(a.targetTracks.length, 6);
assert.strictEqual(a.indexTracks[0].unfolded, true); assert.strictEqual(a.indexTracks[0].count, 4);
assert.strictEqual(a.redetects, 1, 'detection re-runs for the new count');
    assert.deepStrictEqual(a.customMapping, [0, 1, 2], 'mapping reset to the first targets');
assert.strictEqual(a.trackCountMismatch, true);

// ---- export carries part positions ----
a.detectedTracks = [1, 2, 3, 4, 5, 6].map(n => ({ number: n, start: n * 10, end: n * 10 + 9, ignored: false }));
a.resetMappingToTargets();
const req = a.buildExportRequest('f1', a.currentWorkspaceState());
assert.deepStrictEqual(req.track_mapping.map(m => m.discogs), ['A1', 'A1', 'A2', 'B1', 'B2', 'B3']);
assert.deepStrictEqual(req.split_works, ['A2'], 'the request says which works are split (the umbrella position)');

// ---- a work kept as one track is not in split_works ----
const folded = mk();
folded.detectedTracks = [1, 2, 3].map(n => ({ number: n, start: n * 10, end: n * 10 + 9, ignored: false }));
folded.resetMappingToTargets();
assert.deepStrictEqual(folded.buildExportRequest('f1', folded.currentWorkspaceState()).split_works, []);
// ...and the export signature names the split works itself, so a changed split allows another export
assert.ok(a.exportSignature().includes('"splitWorks":["A2"]'));

// ---- workspace JSON round-trip keeps the unfolded state and can fold back ----
const saved = JSON.parse(JSON.stringify(a.captureWorkspace()));
const b = mk();
b.selectedRelease = saved.selectedRelease;
assert.strictEqual(b.indexTracks[0].unfolded, true);
b.setIndexUnfolded(b.indexTracks[0], false);
assert.deepStrictEqual(positions(b), ['A1', 'A2', 'B3']);
assert.strictEqual(b.selectedRelease.tracks[1].title, WORK);
assert.strictEqual(b.selectedRelease.tracks[1].parts.length, 4);
assert.strictEqual(b.selectedRelease.tracks[1].duration, '40:40');

// ---- Undo restores the folded release and the target count ----
a = mk();
const before = JSON.stringify(a.selectedRelease);
a.setIndexUnfolded(a.indexTracks[0], true);
assert.strictEqual(a.toasts[a.toasts.length - 1].action.label, 'Undo');
click(a);
assert.strictEqual(JSON.stringify(a.selectedRelease), before);
assert.strictEqual(a.targetTracks.length, 3);
assert.strictEqual(a.redetects, 2);

// ---- fold drops a side that only the parts had ----
a = mk();
a.selectedRelease.tracks.pop();  // work now ends the release
a.setIndexUnfolded(a.indexTracks[0], true);
assert.deepStrictEqual(a.sideChips.map(g => g.side), ['A', 'B']);
a.selectedSides = ['B'];
a.setIndexUnfolded(a.indexTracks[0], false);
assert.deepStrictEqual(a.sideChips.map(g => g.side), ['A']);
assert.deepStrictEqual(a.selectedSides, ['A'], 'a vanished side is dropped from the selection');

// ---- hand edits: ask first instead of re-detecting ----
a = mk();
a.boundariesEdited = true;
a.setIndexUnfolded(a.indexTracks[0], true);
assert.strictEqual(a.editBanner, true);
assert.strictEqual(a.redetects, 0);

// ---- disabled while analyzing or locked ----
a = mk();
a.analyzing = true;
a.setIndexUnfolded(a.indexTracks[0], true);
assert.deepStrictEqual(positions(a), ['A1', 'A2', 'B3']);

// ---- "Work: Part" display titles (mirror of MetadataHandler._part_title) ----
a = mk();
a.setIndexUnfolded(a.indexTracks[0], true);
const part = a.selectedRelease.tracks[2];
assert.strictEqual(a.prefixPartTitles, true, 'prefix is on by default');
assert.strictEqual(a.partDisplayTitle(part), `${WORK}: II. Largo`);
assert.strictEqual(a.partDisplayTitle({ title: 'Encore' }), 'Encore', 'a non-part track is unchanged');
assert.strictEqual(a.partDisplayTitle({ title: `${WORK.toUpperCase()} - II`, umbrella: { title: WORK } }),
    `${WORK.toUpperCase()} - II`, 'a part already starting with the work title (any case) is left alone');
assert.strictEqual(a.partDisplayTitle({ title: '', umbrella: { title: WORK } }), WORK, 'empty part title falls back to the work');
assert.strictEqual(a.partDisplayTitle({ title: 'X', umbrella: { title: '' } }), 'X');
assert.strictEqual(a.trackOptionLabel(part), `A2 · ${WORK}: II. Largo`);
a.detectedTracks = [1, 2, 3, 4, 5, 6].map(n => ({ number: n, start: n * 10, end: n * 10 + 9, ignored: false }));
a.resetMappingToTargets();
assert.ok(a.regionLabel(a.detectedTracks[2]).startsWith('A2 · Symphony No. 9'));
const firstPart = part.umbrella.parts[0].title;
assert.strictEqual(a.partPrefixExample, `${WORK}: ${firstPart}`, 'checkbox example: the first split part, prefixed');

// the request, signature and workspace carry the toggle
assert.strictEqual(a.buildExportRequest('f1', a.currentWorkspaceState()).prefix_part_titles, true);
const signatureOn = a.exportSignature();
a.prefixPartTitles = false;
assert.strictEqual(a.buildExportRequest('f1', a.currentWorkspaceState()).prefix_part_titles, false);
assert.notStrictEqual(a.exportSignature(), signatureOn, 'toggling allows another export');
assert.strictEqual(a.partDisplayTitle(part), 'II. Largo');
assert.strictEqual(a.trackOptionLabel(part), 'A2 · II. Largo');
assert.strictEqual(a.partPrefixExample, firstPart, 'checkbox example follows the toggle');
const restored = mk();
Object.assign(restored, JSON.parse(JSON.stringify(a.captureWorkspace())));
assert.strictEqual(restored.prefixPartTitles, false, 'workspace round-trip keeps the toggle');

// the rename form edits the bare part title, and renames never leak the prefix
a.prefixPartTitles = true;
a.customMapping = [0, 2, 3, 4, 5, 6];
a.openTrackForm(1, 'edit');
assert.strictEqual(a.trackForm.title, 'II. Largo');
assert.deepStrictEqual(a.customTracksPayload(a.selectedRelease), []);

// choosing another release resets the toggle
a.prefixPartTitles = false;
a.selectRelease(mkRelease());
assert.strictEqual(a.prefixPartTitles, true);

// ---- another recording's workspace holding the same release split: picking it starts split ----
a = mk();
a.setIndexUnfolded(a.indexTracks[0], true);
const splitCopy = a.selectedRelease;
const second = mk();
second.loadAlbumDescription = () => {};
second.currentFileId = 'f2';
second.uploadedFiles = [{ id: 'f1', filename: 'one.wav' }, { id: 'f2', filename: 'two.wav' }];
second.currentFile = second.uploadedFiles[1];
second.workspaces = { f1: { selectedRelease: splitCopy, selectedSides: ['A', 'B'] } };
second.selectedRelease = null;
second.selectRelease(mkRelease());
assert.deepStrictEqual(positions(second), ['A1', 'A1', 'A2', 'B1', 'B2', 'B3'], 'the same release comes up split');
assert.deepStrictEqual(second.splitWorksOf(second.selectedRelease), ['A2']);
// another release id is unaffected, a merged workspace does not split, the recording's own old workspace is ignored
second.selectRelease({ ...mkRelease(), id: 99 });
assert.deepStrictEqual(positions(second), ['A1', 'A2', 'B3']);
second.workspaces = { f1: { selectedRelease: mkRelease(), selectedSides: ['A', 'B'] } };
second.selectRelease(mkRelease());
assert.deepStrictEqual(positions(second), ['A1', 'A2', 'B3'], 'a merged workspace splits nothing');
second.workspaces = { f2: { selectedRelease: splitCopy, selectedSides: ['A', 'B'] }, f9: { selectedRelease: splitCopy, selectedSides: ['A', 'B'] } };
second.selectRelease(mkRelease());
assert.deepStrictEqual(positions(second), ['A1', 'A2', 'B3'], 'only other recordings that still exist count');


// ---- the auto-split says so, and its Undo keeps the work whole through the button's path ----
const toastOf = app => app.toasts.filter(toast => /as on your other recording/.test(toast.message)).pop();
second.workspaces = { f1: { selectedRelease: splitCopy, selectedSides: ['A', 'B'] } };
second.selectRelease(mkRelease());
assert.strictEqual(toastOf(second).message, `Split ${WORK} into parts, as on your other recording.`);
assert.strictEqual(toastOf(second).action.label, 'Undo');
second.runToastAction(toastOf(second).id);
assert.deepStrictEqual(positions(second), ['A1', 'A2', 'B3'], 'Undo keeps it as one track');

// ---- the prefix choice comes from that workspace ----
second.workspaces = { f1: { selectedRelease: splitCopy, selectedSides: ['A', 'B'], prefixPartTitles: false } };
second.selectRelease(mkRelease());
assert.strictEqual(second.prefixPartTitles, false, 'bare part titles on this recording too');
second.workspaces = { f1: { selectedRelease: splitCopy, selectedSides: ['A', 'B'], prefixPartTitles: true } };
second.selectRelease(mkRelease());
assert.strictEqual(second.prefixPartTitles, true);

// ---- sides are suggested from the SPLIT tracks: a work over the whole record, this recording is side B ----
const wholeRecord = () => ({ id: 31, artist: 'X', title: 'Whole', tracks: [{ position: 'A1', title: WORK, duration: '14:00',
    parts: [['A1', 'I', '2:00'], ['A2', 'II', '2:00'], ['B1', 'III', '5:00'], ['B2', 'IV', '5:00']]
        .map(([position, title, duration]) => ({ position, title, duration })) }] });
a = mk();
a.selectedRelease = wholeRecord();
a.selectedSides = ['A', 'B'];
a.setIndexUnfolded(a.indexTracks[0], true);
const sideB = mk();
sideB.loadAlbumDescription = () => {};
sideB.currentFileId = 'f2';
sideB.uploadedFiles = [{ id: 'f1', filename: 'one.wav' }, { id: 'f2', filename: 'two.wav', duration: 620, musicDuration: 600 }];
sideB.currentFile = sideB.uploadedFiles[1];
sideB.workspaces = { f1: { selectedRelease: a.selectedRelease, selectedSides: ['A', 'B'] } };
sideB.selectedRelease = null;
sideB.selectRelease(wholeRecord());
assert.deepStrictEqual([...sideB.selectedSides], ['B'], 'side B suggested by its length');
assert.deepStrictEqual(sideB.targetTracks.map(track => track.position), ['B1', 'B2']);

// ---- only the split work is split again, and the passed release is never mutated ----
const twoWorks = () => ({ id: 41, artist: 'X', title: 'Two', tracks: [
    { position: 'A1', title: 'Suite One', duration: '', parts: [['A1', 'a'], ['A2', 'b']].map(([position, title]) => ({ position, title, duration: '' })) },
    { position: 'B1', title: 'Suite Two', duration: '', parts: [['B1', 'c'], ['B2', 'd']].map(([position, title]) => ({ position, title, duration: '' })) }] });
a = mk();
a.selectedRelease = twoWorks();
a.selectedSides = ['A', 'B'];
a.setIndexUnfolded(a.indexTracks[1], true);
second.workspaces = { f1: { selectedRelease: a.selectedRelease, selectedSides: ['A', 'B'] } };
const picked = twoWorks();
const pickedJson = JSON.stringify(picked);
second.selectRelease(picked);
assert.strictEqual(JSON.stringify(picked), pickedJson, 'the passed release is not mutated');
assert.deepStrictEqual(second.indexTracks.map(entry => [entry.title, entry.unfolded]), [['Suite One', false], ['Suite Two', true]]);


// ---- the auto-split's Undo merges EVERY auto-split work in one edit, even with a pending redetect ----
{
    const hostApp = mk();
    hostApp.selectedRelease = twoWorks();
    hostApp.selectedSides = ['A', 'B'];
    hostApp.setIndexUnfolded(hostApp.indexTracks[0], true);
    hostApp.analyzing = false;
    hostApp.setIndexUnfolded(hostApp.indexTracks[1], true);
    const bothSplit = hostApp.selectedRelease;
    const other = mk();
    other.loadAlbumDescription = () => {};
    other.currentFileId = 'f2';
    other.uploadedFiles = [{ id: 'f1', filename: 'one.wav' }, { id: 'f2', filename: 'two.wav' }];
    other.currentFile = other.uploadedFiles[1];
    other.workspaces = { f1: { selectedRelease: bothSplit, selectedSides: ['A', 'B'] } };
    other.selectedRelease = null;
    // Like the real redetectForTargets: it marks the recording as analyzing at once, and stays pending
    other.redetects = 0;
    other.redetectForTargets = function () { this.redetects++; this.analyzing = true; return new Promise(() => {}); };
    other.selectRelease(twoWorks());
    other.analyzing = false;   // the pick's own detection is over
    assert.deepStrictEqual(other.indexTracks.map(entry => entry.unfolded), [true, true]);
    assert.strictEqual(toastOf(other).message, 'Split Suite One, Suite Two into parts, as on your other recording.');
    other.redetects = 0;
    other.runToastAction(toastOf(other).id);
    assert.deepStrictEqual(other.indexTracks.map(entry => entry.unfolded), [false, false], 'both works are whole again');
    assert.deepStrictEqual(positions(other), ['A1', 'B1']);
    assert.strictEqual(other.redetects, 1, 'one re-detection');
    assert.ok(!other.toasts.some(toast => /kept as one track/.test(toast.message)), 'no per-work toasts from this Undo');
    assert.deepStrictEqual(other.splitWorksOf(other.selectedRelease), []);

    // a custom track between a work's parts is not swallowed by the merge (its parts are found by isPartOf)
    const withCustom = mk();
    withCustom.selectedRelease = twoWorks();
    withCustom.selectedSides = ['A', 'B'];
    withCustom.setIndexUnfolded(withCustom.indexTracks[0], true);
    withCustom.analyzing = false;
    withCustom.setIndexUnfolded(withCustom.indexTracks[1], true);
    withCustom.analyzing = false;
    const customTracks = withCustom.selectedRelease.tracks.slice();
    customTracks.splice(1, 0, { position: 'A1x', title: 'Mine', duration: '', custom: true });
    withCustom.selectedRelease = { ...withCustom.selectedRelease, tracks: customTracks };
    withCustom.mergeAllIndexTracks();
    assert.deepStrictEqual(positions(withCustom), ['A1', 'A1x', 'B1'], 'only the works\' parts are replaced');
}

// ---- a work flagged unsplittable (numeric parts) is never offered or applied as a split ----
{
    const numericWork = () => ({ id: 51, artist: 'X', title: 'Numeric', tracks: [
        { position: 'A1', title: 'One', duration: '' },
        { position: 'A2', title: 'Suite', duration: '', splittable: false, parts: [['1.1', 'I'], ['1.2', 'II']].map(([position, title]) => ({ position, title, duration: '' })) }] });
    const flagged = mk();
    flagged.selectedRelease = numericWork();
    flagged.selectedSides = ['A'];
    assert.deepStrictEqual(flagged.indexTracks, [], 'no Split button for it');
    // another recording's workspace claims the same work split: the unsplittable one stays whole
    const forced = mk();
    forced.loadAlbumDescription = () => {};
    forced.currentFileId = 'f2';
    forced.uploadedFiles = [{ id: 'f1', filename: 'one.wav' }, { id: 'f2', filename: 'two.wav' }];
    forced.currentFile = forced.uploadedFiles[1];
    const claimedSplit = { ...numericWork(), tracks: [numericWork().tracks[0],
        ...numericWork().tracks[1].parts.map(part => ({ ...part, umbrella: { position: 'A2', title: 'Suite', parts: numericWork().tracks[1].parts } }))] };
    forced.workspaces = { f1: { selectedRelease: claimedSplit, selectedSides: ['A'] } };
    forced.selectedRelease = null;
    forced.selectRelease(numericWork());
    assert.deepStrictEqual(positions(forced), ['A1', 'A2'], 'never auto-split');
    assert.strictEqual(forced.toasts.some(toast => /as on your other recording/.test(toast.message)), false);
    // renaming such a work needs no split first (it cannot be split)
    assert.notStrictEqual(flagged.renameTrack(1, 'Suite, renamed'), 'Split this index track into its parts to rename a movement.');
    // a client-built (title source) umbrella has no flag and counts as splittable
    const borrowed = mk();
    borrowed.selectedRelease = { id: 52, artist: 'X', title: 'B', tracks: [
        { position: 'A1', title: 'Work', duration: '', parts: [['A1', 'a'], ['A2', 'b']].map(([position, title]) => ({ position, title, duration: '' })) }] };
    assert.deepStrictEqual(borrowed.indexTracks.map(entry => entry.unfolded), [false]);
    // the title-source panel still sees an unsplittable donor work's movements
    assert.deepStrictEqual(flagged.replaceableWorks().map(work => work.slots), [['A1'], ['1.1', '1.2']]);
}

// ---- a workspace whose work comes from a title source (borrowed movements) is not a Discogs split ----
{
    const borrowedHost = mk();
    borrowedHost.setIndexUnfolded(borrowedHost.indexTracks[0], true);
    const target = mk();
    target.loadAlbumDescription = () => {};
    target.currentFileId = 'f2';
    target.uploadedFiles = [{ id: 'f1', filename: 'one.wav' }, { id: 'f2', filename: 'two.wav' }];
    target.currentFile = target.uploadedFiles[1];
    target.workspaces = { f1: { selectedRelease: borrowedHost.selectedRelease, selectedSides: ['A', 'B'],
        titleSource: { release_id: 5, replace_position: 'A2', donor_position: null, assignments: [] } } };
    target.selectedRelease = null;
    target.selectRelease(mkRelease());
    assert.deepStrictEqual(positions(target), ['A1', 'A2', 'B3'], 'not auto-split from a title-source workspace');
}

// ---- "Use same release as ...": a release with borrowed movements comes with its title source ----
{
    const hostApp = mk();
    hostApp.selectedRelease = { id: 61, artist: 'X', title: 'Borrowed', tracks: [
        { position: 'A1', title: 'Allegro', duration: '2:00', umbrella: { position: 'A1', title: 'Work', parts: [{ position: 'A1', title: 'Allegro' }, { position: 'A2', title: 'Adagio' }] } },
        { position: 'A2', title: 'Adagio', duration: '3:00', umbrella: { position: 'A1', title: 'Work', parts: [{ position: 'A1', title: 'Allegro' }, { position: 'A2', title: 'Adagio' }] } }] };
    const borrowedSource = { release_id: 5, label: 'Donor', work: 'Work', replace_position: 'A1', donor_position: 'A1', assignments: [{ position: 'A1', source: '1.1' }, { position: 'A2', source: '1.2' }] };
    const target = mk();
    target.loadAlbumDescription = () => {};
    target.currentFileId = 'f2';
    target.uploadedFiles = [{ id: 'f1', filename: 'one.wav' }, { id: 'f2', filename: 'two.wav' }];
    target.currentFile = target.uploadedFiles[1];
    target.workspaces = { f1: { selectedRelease: hostApp.selectedRelease, selectedSides: ['A'], titleSource: borrowedSource } };
    target.selectedRelease = null;
    const [shortcut] = target.sameReleaseShortcuts;
    assert.deepStrictEqual(shortcut.titleSource, borrowedSource);
    target.selectSameRelease(shortcut);
    assert.deepStrictEqual(target.titleSource, borrowedSource, 'the borrowed tracks keep the title source that explains them');
    assert.notStrictEqual(target.titleSource, borrowedSource, 'a copy: the other workspace is untouched');
    assert.deepStrictEqual(positions(target), ['A1', 'A2']);
    // a plain release picked afterwards clears it again
    target.selectRelease(mkRelease());
    assert.strictEqual(target.titleSource, null);
}
console.log('unfold index ok');
