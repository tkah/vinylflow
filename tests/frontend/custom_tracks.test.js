// Custom tracks and renames: add from a track row, rename / reset / remove, copy-on-write of the
// (possibly shared) release, no re-detection, readiness, export request, Undo, workspace round-trip.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'backend', 'static', 'app.js'), 'utf8');
const vinylApp = new Function(src + ';return vinylApp;')();

// The server's pattern for a custom or renamed track's position (PART_POSITION_PATTERN in metadata_handler.py)
const POSITION_SHAPE = /^[A-Z]+\d+(?:[.\-]?[a-z]+|[.\-]\d+)?$/;

const mkRelease = () => ({ id: 77, artist: 'The Band', title: 'Album', tracks: [
    { position: 'A1', title: 'One', duration: '3:00' },
    { position: 'A2', title: 'Two', duration: '4:00' },
    { position: 'B1', title: 'Three', duration: '2:30' },
    { position: 'B4', title: 'Four', duration: '5:00' },
    { position: 'B6', title: 'Six', duration: '1:00' }] });

function mk(release = mkRelease(), trackCount = 6) {
    const a = vinylApp();
    a.$nextTick = async () => {};
    a.currentFileId = 'f1';
    a.uploadedFiles = [{ id: 'f1', filename: 'one.wav', duration: 400 }];
    a.currentFile = a.uploadedFiles[0];
    a.selectedRelease = release;
    a.selectedSides = ['A', 'B'];
    a.detectedTracks = Array.from({ length: trackCount }, (_, i) => i + 1).map(n => ({ number: n, start: n * 10, end: n * 10 + 9, ignored: false }));
    a.customMapping = Array.from({ length: trackCount }, (_, i) => Math.min(i, release.tracks.length - 1));   // the sixth split has no track of its own: it doubles up on B6
    a.refreshRegionLabels = () => {};
    a.saveWorkspace = () => { a.saves = (a.saves || 0) + 1; };
    a.redetects = 0;
    a.redetectForTargets = () => { a.redetects++; return Promise.resolve(true); };
    a.analyzeGuided = a.redetectForTargets;
    return a;
}
const click = a => a.runToastAction(a.toasts[a.toasts.length - 1].id);
const positions = a => a.selectedRelease.tracks.map(t => t.position);
const ready = a => a.exportProblem(a.currentFile, a.currentWorkspaceState(false));

// ---- add from a row: prefill, insert order, remap, no re-detection ----
let a = mk();
const shared = a.selectedRelease;                       // what another workspace would also hold
const sharedJson = JSON.stringify(shared);
const cuts = JSON.stringify(a.detectedTracks);
a.openTrackForm(4, 'add');                              // row 5 maps to B6; the row above maps to B4
assert.strictEqual(a.trackForm.position, 'B5', 'next free position after the neighbour above');
assert.strictEqual(ready(a), 'Position B6 is mapped more than once.', 'the double-up is the problem we are fixing');
assert.strictEqual(a.addCustomTrack(4, ' b5 ', '  Hidden Gem  '), '');
assert.deepStrictEqual(positions(a), ['A1', 'A2', 'B1', 'B4', 'B5', 'B6']);
assert.deepStrictEqual(a.selectedRelease.tracks[4], { position: 'B5', title: 'Hidden Gem', duration: '', custom: true });
assert.deepStrictEqual(a.customMapping, [0, 1, 2, 3, 4, 5], 'mapping shifted by the insert; this row maps to the new track');
assert.strictEqual(a.redetects, 0, 'no re-detection');
assert.strictEqual(JSON.stringify(a.detectedTracks), cuts, 'no cut moved');
assert.strictEqual(ready(a), '', 'every track is mapped to a unique position');
assert.strictEqual(a.selectedRelease !== shared, true);
assert.strictEqual(JSON.stringify(shared), sharedJson, 'copy-on-write: the shared release object is untouched');
assert.strictEqual(a.trackCountMismatch, false);
assert.ok(a.saves >= 1, 'workspace saved');
assert.strictEqual(a.trackOptionLabel(a.selectedRelease.tracks[4]), 'B5 · Hidden Gem · custom');
assert.strictEqual(a.toasts[a.toasts.length - 1].action.label, 'Undo');

// ---- a title with control characters is refused inline, like the server does ----
{
    const control = mk();
    const before = JSON.stringify(control.selectedRelease);
    for (const bad of ['Bad\u0007bell', 'Tab\there', 'Line\nbreak', 'Del\u007f']) {
        assert.match(control.addCustomTrack(4, 'B5', bad), /control characters/, `add refuses ${JSON.stringify(bad)}`);
        assert.match(control.renameTrack(0, bad), /control characters/, 'rename refuses it');
    }
    assert.strictEqual(JSON.stringify(control.selectedRelease), before, 'nothing changed');
    assert.strictEqual(control.addCustomTrack(4, 'B5', 'Fine \u00e9 title'), '', 'accented letters are fine');
    assert.match(control.editCustomTrack(4, 'B5', 'Bad\u0007'), /control characters/);
}

// ---- export request carries custom_tracks ----
let req = a.buildExportRequest('f1', a.currentWorkspaceState(false));
assert.deepStrictEqual(req.custom_tracks, [{ position: 'B5', title: 'Hidden Gem' }]);
assert.deepStrictEqual(req.track_mapping.map(m => m.discogs), ['A1', 'A2', 'B1', 'B4', 'B5', 'B6']);
assert.deepStrictEqual(a.buildExportRequest('f1', mk().currentWorkspaceState(false)).custom_tracks, [], 'nothing custom: empty list');

// ---- Undo ----
click(a);
assert.strictEqual(JSON.stringify(a.selectedRelease), sharedJson);
assert.deepStrictEqual(a.customMapping, [0, 1, 2, 3, 4, 4]);
assert.strictEqual(a.redetects, 0);

// ---- a position before every other (new side) and one on an unselected side ----
a = mk();
a.selectedSides = ['A'];
a.detectedTracks = a.detectedTracks.slice(0, 2);
a.customMapping = [0, 1];
assert.strictEqual(a.addCustomTrack(1, 'A3', 'Extra'), '');
assert.deepStrictEqual(positions(a).slice(0, 4), ['A1', 'A2', 'A3', 'B1']);
assert.deepStrictEqual(a.customMapping, [0, 2]);
assert.strictEqual(a.addCustomTrack(0, 'C1', 'Bonus'), '');
assert.strictEqual(positions(a).pop(), 'C1');

// ---- refused: duplicate, malformed, blank, too long ----
a = mk();
const before = JSON.stringify(a.selectedRelease);
assert.match(a.addCustomTrack(0, 'B4', 'x'), /B4 is already on this release/);
assert.match(a.addCustomTrack(0, '5', 'x'), /side letter and a number/);
assert.match(a.addCustomTrack(0, 'B5.1.1', 'x'), /side letter and a number/);   // B5.1 is a valid sub-track shape now
assert.match(a.addCustomTrack(0, 'B5', '   '), /Enter a title/);
assert.match(a.addCustomTrack(0, 'B5', 'x'.repeat(201)), /under 200/);
assert.strictEqual(JSON.stringify(a.selectedRelease), before);
assert.strictEqual(a.toasts.length, 0);
a.openTrackForm(4, 'add');
a.trackForm.position = 'B4'; a.trackForm.title = 'Dup';
a.submitTrackForm();
assert.match(a.trackForm.error, /already on this release/, 'the form stays open with the message');
a.trackForm.position = 'B5';
a.submitTrackForm();
assert.strictEqual(a.trackForm, null, 'form closes after a successful add');

// ---- locked recording: nothing changes ----
a = mk();
Object.defineProperty(a, 'currentLocked', { get: () => true });
assert.match(a.addCustomTrack(0, 'B5', 'x'), /Not available/);
assert.match(a.renameTrack(0, 'x'), /Not available/);
a.openTrackForm(0, 'edit');
assert.strictEqual(a.trackForm, null);

// ---- rename: copy-on-write, keeps position / length, original kept, reset ----
a = mk();
const other = a.selectedRelease;                        // another workspace's view of the same release
const otherJson = JSON.stringify(other);
assert.strictEqual(a.renameTrack(1, '  Deux  '), '');
assert.strictEqual(JSON.stringify(other), otherJson, 'shared release object untouched');
assert.deepStrictEqual(a.selectedRelease.tracks[1], { position: 'A2', title: 'Deux', duration: '4:00', originalTitle: 'Two', renamed: true });
assert.strictEqual(a.trackOptionLabel(a.selectedRelease.tracks[1]), 'A2 · Deux · renamed');
assert.strictEqual(a.redetects, 0);
assert.deepStrictEqual(a.customMapping, [0, 1, 2, 3, 4, 4], 'mapping unchanged by a rename');
assert.strictEqual(a.renameTrack(1, 'Deux again'), '');
assert.strictEqual(a.selectedRelease.tracks[1].originalTitle, 'Two', 'the Discogs title is kept through repeated renames');
assert.deepStrictEqual(a.buildExportRequest('f1', a.currentWorkspaceState(false)).custom_tracks, [{ position: 'A2', title: 'Deux again' }]);
a.openTrackForm(1, 'edit');
assert.strictEqual(a.trackForm.title, 'Deux again');
a.resetTrackTitle();
assert.deepStrictEqual(a.selectedRelease.tracks[1], { position: 'A2', title: 'Two', duration: '4:00' });
assert.deepStrictEqual(a.buildExportRequest('f1', a.currentWorkspaceState(false)).custom_tracks, []);
assert.match(a.resetRenamedTrack(1), /Not available/, 'nothing to reset');
a.renameTrack(2, 'Trois');
a.renameTrack(2, 'Three');                              // typing the Discogs title back is a reset
assert.strictEqual(a.selectedRelease.tracks[2].renamed, undefined);
assert.match(a.renameTrack(2, ' '), /Enter a title/);
click(a); click(a);                                      // undo toasts, newest first

// ---- rename Undo ----
a = mk();
const pristine = JSON.stringify(a.selectedRelease);
a.renameTrack(0, 'Uno');
click(a);
assert.strictEqual(JSON.stringify(a.selectedRelease), pristine);

// ---- renaming a custom track just retitles it (no originalTitle) ----
a = mk();
a.addCustomTrack(4, 'B5', 'Hidden');
a.renameTrack(4, 'Hidden Gem');
assert.deepStrictEqual(a.selectedRelease.tracks[4], { position: 'B5', title: 'Hidden Gem', duration: '', custom: true });

// ---- editing a row whose track other rows share: Save adds a new track for this row only ----
a = mk();
const sharedBefore = JSON.stringify(a.selectedRelease);
a.openTrackForm(5, 'edit');                             // rows 5 and 6 both map to B6
assert.deepStrictEqual(a.trackForm.sharedWith, [5], 'row number of the other row on B6');
assert.strictEqual(a.trackForm.position, 'B7', 'prefilled with the next free position');
assert.strictEqual(a.trackForm.title, 'Six');
a.trackForm.title = 'Bonus';
a.submitTrackForm();
assert.strictEqual(a.trackForm, null);
assert.deepStrictEqual(positions(a), ['A1', 'A2', 'B1', 'B4', 'B6', 'B7']);
assert.strictEqual(a.selectedRelease.tracks[4].title, 'Six', 'the shared entry keeps its title');
assert.deepStrictEqual(a.selectedRelease.tracks[5], { position: 'B7', title: 'Bonus', duration: '', custom: true });
assert.deepStrictEqual(a.customMapping, [0, 1, 2, 3, 4, 5], 'only this row moved to the new track');
assert.strictEqual(ready(a), '', 'no position is mapped twice any more');
assert.strictEqual(a.redetects, 0);
click(a);
assert.strictEqual(JSON.stringify(a.selectedRelease), sharedBefore);
assert.deepStrictEqual(a.customMapping, [0, 1, 2, 3, 4, 4]);

// plural note data, and the position field is enabled for a shared entry's form
a = mk();
a.customMapping = [0, 1, 2, 4, 4, 4];
a.openTrackForm(3, 'edit');
assert.deepStrictEqual(a.trackForm.sharedWith, [5, 6]);
assert.strictEqual(a.trackFormPositionLocked(), false);

// "Rename all" keeps the old behaviour: one shared entry, every row shows the new title
a = mk();
a.openTrackForm(5, 'edit');
a.trackForm.title = 'Everywhere';
a.renameAllSharedTracks();
assert.strictEqual(a.trackForm, null);
assert.strictEqual(a.selectedRelease.tracks[4].title, 'Everywhere');
assert.deepStrictEqual(a.customMapping, [0, 1, 2, 3, 4, 4]);
assert.strictEqual(positions(a).length, 5);

// a shared form refuses a taken position and stays open
a = mk();
a.openTrackForm(5, 'edit');
a.trackForm.position = 'B4';
a.submitTrackForm();
assert.match(a.trackForm.error, /B4 is already on this release/);

// not shared: unchanged (no sharedWith, position disabled, plain rename)
a = mk();
a.openTrackForm(0, 'edit');
assert.deepStrictEqual(a.trackForm.sharedWith, []);
assert.strictEqual(a.trackForm.position, 'A1');
assert.strictEqual(a.trackFormPositionLocked(), true);
a.trackForm.title = 'Uno';
a.submitTrackForm();
assert.strictEqual(a.selectedRelease.tracks[0].title, 'Uno');
assert.strictEqual(positions(a).length, 5);

// an ignored row on the same entry does not count as sharing
a = mk();
a.detectedTracks[4].ignored = true;
a.openTrackForm(5, 'edit');
assert.deepStrictEqual(a.trackForm.sharedWith, []);

// ---- custom track position is editable ----
a = mk();
a.addCustomTrack(4, 'B5', 'Hidden');                    // tracks A1 A2 B1 B4 B5* B6; rows -> [0,1,2,3,4,5]
const titleOfRow = i => a.mappedTrack(i).title;
const titlesBefore = [0, 1, 2, 3, 4, 5].map(titleOfRow);
const customJson = JSON.stringify(a.selectedRelease);
const customMapping = [...a.customMapping];
a.openTrackForm(4, 'edit');
assert.strictEqual(a.trackForm.sharedWith.length, 0);
assert.strictEqual(a.trackFormPositionLocked(), false, 'custom entries can move');
a.trackForm.position = ' b7 ';
a.trackForm.title = 'Moved';
a.submitTrackForm();
assert.strictEqual(a.trackForm, null);
assert.deepStrictEqual(positions(a), ['A1', 'A2', 'B1', 'B4', 'B6', 'B7']);
assert.deepStrictEqual(a.selectedRelease.tracks[5], { position: 'B7', title: 'Moved', duration: '', custom: true });
assert.deepStrictEqual([0, 1, 2, 3, 4, 5].map(titleOfRow), titlesBefore.map(t => (t === 'Hidden' ? 'Moved' : t)),
    'every row still points at the same track');
assert.strictEqual(a.redetects, 0);
click(a);
assert.strictEqual(JSON.stringify(a.selectedRelease), customJson);
assert.deepStrictEqual(a.customMapping, customMapping);

// invalid or taken positions change nothing
a = mk();
a.addCustomTrack(4, 'B5', 'Hidden');
const stable = JSON.stringify(a.selectedRelease);
const toastCount = a.toasts.length;
a.openTrackForm(4, 'edit');
a.trackForm.position = '7';
a.submitTrackForm();
assert.match(a.trackForm.error, /side letter and a number/);
a.trackForm.position = 'B6';
a.submitTrackForm();
assert.match(a.trackForm.error, /B6 is already on this release/);
assert.strictEqual(JSON.stringify(a.selectedRelease), stable);
assert.strictEqual(a.toasts.length, toastCount);
a.trackForm.position = 'B5';                            // its own position and a new title: plain rename
a.trackForm.title = 'Renamed';
a.submitTrackForm();
assert.strictEqual(a.selectedRelease.tracks[4].title, 'Renamed');
assert.strictEqual(a.selectedRelease.tracks[4].position, 'B5');

// moving the only track of a side adds the new side and prunes the empty one
a = mk();
a.selectedSides = ['A', 'B'];
a.addCustomTrack(0, 'C1', 'Bonus');
a.openTrackForm(0, 'edit');
a.trackForm.position = 'B9';
a.submitTrackForm();
assert.ok(a.selectedSides.includes('B'));
assert.ok(!a.selectedSides.includes('C'), 'a side with no tracks left is dropped');

// ---- remove: only when no other row maps to it; undo ----
a = mk();
a.addCustomTrack(4, 'B5', 'Hidden');                    // row 5 -> B5 (index 4)
a.setMapping(5, 4);                                     // row 6 also maps to it
assert.match(a.removeCustomTrack(4, 4), /Another track is mapped to B5/);
assert.strictEqual(a.selectedRelease.tracks.length, 6);
a.setMapping(5, 5);
const withCustom = JSON.stringify(a.selectedRelease);
const mappingWith = [...a.customMapping];
assert.strictEqual(a.removeCustomTrack(4, 4), '');
assert.deepStrictEqual(positions(a), ['A1', 'A2', 'B1', 'B4', 'B6']);
assert.deepStrictEqual(a.customMapping, [0, 1, 2, 3, 3, 4], 'this row falls back to the track before; later rows shift down');
assert.strictEqual(a.redetects, 0);
click(a);
assert.strictEqual(JSON.stringify(a.selectedRelease), withCustom);
assert.deepStrictEqual(a.customMapping, mappingWith);
assert.match(a.removeCustomTrack(0, 0), /Not available/, 'Discogs tracks cannot be removed');

// ---- Undo declines once another release replaced the edit ----
a = mk();
a.addCustomTrack(4, 'B5', 'Hidden');
a.selectedRelease = mkRelease();
click(a);
assert.strictEqual(positions(a).length, 5, 'unchanged');
assert.strictEqual(a.toasts[a.toasts.length - 1].type, 'warning');

// ---- workspace JSON round-trip keeps custom + renamed entries and the export payload ----
a = mk();
a.addCustomTrack(4, 'B5', 'Hidden');
a.renameTrack(1, 'Deux');
const saved = JSON.parse(JSON.stringify(a.captureWorkspace()));
const b = mk();
b.selectedRelease = saved.selectedRelease;
b.customMapping = saved.customMapping;
assert.deepStrictEqual(b.customTracksPayload(b.selectedRelease), [{ position: 'A2', title: 'Deux' }, { position: 'B5', title: 'Hidden' }]);
assert.strictEqual(b.selectedRelease.tracks[1].originalTitle, 'Two');
assert.strictEqual(ready(b), '');

// ---- the export signature changes, so a completed export is marked as changed ----
a = mk();
const signature = a.exportSignature();
a.renameTrack(0, 'Uno');
assert.notStrictEqual(a.exportSignature(), signature);

// ---- changing the release drops an open form ----
a = mk();
a.openTrackForm(0, 'add');
a.changeRelease();
assert.strictEqual(a.trackForm, null);
// ---- review round: positions ----
// Discogs positions with a letter suffix (and PART_POSITION_PATTERN's shapes) are renamed and exported
for (const position of ['A1a', 'B4a', 'B1.a', 'B4.1', 'B4-2']) {
    const lettered = mkRelease();
    lettered.tracks[0].position = position;
    a = mk(lettered);
    assert.strictEqual(a.renameTrack(0, 'Uno'), '', position);
    assert.deepStrictEqual(a.customTracksPayload(), [{ position, title: 'Uno' }]);
    assert.ok(POSITION_SHAPE.test(position), `${position} matches the server's pattern`);
}
// a rename at a position the server would refuse is stopped in the form, never sent
const odd = mkRelease();
odd.tracks[0].position = '1';
a = mk(odd);
assert.match(a.renameTrack(0, 'Uno'), /position/i);
assert.strictEqual(a.selectedRelease.tracks[0].title, 'One', 'nothing changed');
a.openTrackForm(0, 'edit');
a.trackForm.title = 'Uno';
a.submitTrackForm();
assert.match(a.trackForm.error, /position/i, 'the form stays open with the message');
// a new custom position may be lettered too; the side letters are upper-cased, the suffix is not
a = mk();
assert.strictEqual(a.addCustomTrack(0, ' b4a ', 'Sub'), '');
assert.ok(a.selectedRelease.tracks.some(t => t.position === 'B4a' && t.custom));
assert.match(mk().addCustomTrack(0, 'B4A', 'x'), /Position/);
// every custom or renamed entry counts toward the limit the server enforces
const wide = { id: 1, artist: 'x', title: 'y', tracks: Array.from({ length: 100 }, (_, i) => ({ position: `A${i + 1}`, title: `t${i}`, duration: '' })) };
a = mk(wide);
for (let i = 0; i < 99; i++) assert.strictEqual(a.renameTrack(i, `r${i}`), '');
assert.strictEqual(a.customTracksPayload().length, 99);
assert.match(a.renameTrack(99, 'one too many'), /limited to 99/);
assert.match(a.addCustomTrack(0, 'Z1', 'x'), /limited to 99/);
assert.strictEqual(a.selectedRelease.tracks[99].title, 't99');
a.renameTrack(0, 'r0 again');   // changing one already counted is fine
assert.strictEqual(a.selectedRelease.tracks[0].title, 'r0 again');

// ---- Undo restores what the edit changed, and only while nothing replaced it ----
// a rename's Undo restores the release only: a mapping change made since stays (S2)
a = mk();
a.renameTrack(0, 'Uno');
a.setMapping(4, 3);
click(a);
assert.strictEqual(a.selectedRelease.tracks[0].title, 'One');
assert.deepStrictEqual([...a.customMapping], [0, 1, 2, 3, 3, 4]);
// ... and so do the sides and a re-detection (S3)
a = mk();
a.renameTrack(0, 'Uno');
a.selectedSides = ['A'];
a.setDetectedTracks([{ number: 1, start: 0, end: 5 }, { number: 2, start: 5, end: 9 }]);
a.resetMappingToTargets();
click(a, 0);
assert.deepStrictEqual([...a.selectedSides], ['A']);
assert.strictEqual(a.customMapping.length, a.detectedTracks.length);
// add: a re-detection since (6 tracks) leaves a valid mapping (S3b)
a = mk();
a.addCustomTrack(4, 'B5', 'Hidden');
a.setDetectedTracks(Array.from({ length: 6 }, (_, i) => ({ number: i + 1, start: i * 10, end: i * 10 + 9 })));
a.resetMappingToTargets();
click(a, 0);
assert.strictEqual(a.customMapping.length, a.detectedTracks.length);
a.detectedTracks.forEach((_, i) => assert.ok(a.mappedTrack(i), `row ${i} maps to a track`));
// add: a dropdown change since keeps the user's mapping out of the restored one
a = mk();
a.addCustomTrack(4, 'B5', 'Hidden');
a.setMapping(0, 2);
click(a);
assert.strictEqual(a.selectedRelease.tracks.length, 5);
assert.strictEqual(a.customMapping.length, 6);
a.customMapping.forEach((mapped, i) => assert.ok(a.mappedTrack(i), `row ${i} maps to a track`));
// add: the user's hand-made mapping comes back only while nothing changed it since
a = mk();
a.customMapping = [0, 1, 2, 3, 3, 4];
a.addCustomTrack(4, 'B5', 'Hidden');
click(a);
assert.deepStrictEqual([...a.customMapping], [0, 1, 2, 3, 3, 4], 'untouched since the edit: the hand-made mapping is back');
a = mk();
a.customMapping = [0, 1, 2, 3, 3, 4];
a.addCustomTrack(4, 'B5', 'Hidden');
a.setMapping(0, 2);
click(a);
assert.deepStrictEqual([...a.customMapping], [0, 1, 2, 3, 4, 4], 'changed since: rebuilt for the restored release, not the stale one');
// add: sides the user picked since stay theirs
a = mk();
a.addCustomTrack(4, 'B5', 'Hidden');
a.selectedSides = ['A'];
click(a);
assert.deepStrictEqual([...a.selectedSides], ['A']);
// add: Undo gives back the reversed flag (S8)
a = mk();
a.reverseMapping();
const reversedMapping = [...a.customMapping];
a.addCustomTrack(0, 'B7', 'x');
click(a);
assert.deepStrictEqual([...a.customMapping], reversedMapping);
assert.strictEqual(a.trackMappingReversed, true);
// add on a new side selects it; Undo drops it again
a = mk();
a.selectedSides = ['A'];
a.detectedTracks = a.detectedTracks.slice(0, 2);
a.customMapping = [0, 1];
assert.strictEqual(a.addCustomTrack(0, 'B7', 'Bonus'), '');
assert.ok(a.selectedSides.includes('B'), 'the new track\'s side is selected');
click(a);
assert.deepStrictEqual([...a.selectedSides], ['A']);

// ---- an Undo of the borrow no longer discards a later rename (reviewer's second script) ----
a = mk({ id: 77, artist: 'x', title: 'y', tracks: [
    { position: 'A1', title: 'One', duration: '' }, { position: 'A2', title: 'Two', duration: '4:00' }] }, 2);
a.selectedSides = ['A'];
a.sidesTouched = true;
a.donors = { ...a.donors, releaseId: 77 };
a.rememberChoice = () => {};
a.applyDonor({ release_id: 9, label: 'L', lengths: { 0: '3:00' }, positions: { 0: 'A1' } });
assert.strictEqual(a.selectedRelease.tracks[0].duration, '3:00');
const borrowToast = a.toasts[a.toasts.length - 1].id;
assert.strictEqual(a.renameTrack(1, 'Deux'), '');
a.runToastAction(borrowToast);
assert.strictEqual(a.selectedRelease.tracks[1].title, 'Deux', 'the rename is kept');
assert.strictEqual(a.selectedRelease.tracks[0].duration, '3:00', 'so are the borrowed lengths');
assert.strictEqual(a.toasts[a.toasts.length - 1].type, 'warning');

// ---- an open form closes on every path that changes the row's mapping, the rows or their state ----
const closesOn = (name, change) => {
    const app = mk();
    app.customMapping = [0, 1, 2, 3, 3];
    app.openTrackForm(3, 'edit');
    assert.ok(app.trackForm, `${name}: the form opened`);
    change(app);
    assert.strictEqual(app.trackForm, null, `${name} closes the form`);
};
closesOn('the dropdown', app => app.setMapping(3, 1));
closesOn('Reverse', app => app.reverseMapping());
closesOn('un-ignoring a track', app => app.toggleTrackIgnored(app.detectedTracks[4]));
closesOn('ignoring a track', app => app.toggleTrackIgnored(app.detectedTracks[0]));
closesOn('delete track', app => { app.addTrackRegions = () => {}; app.deleteTrack(2); });
closesOn('a split at the context menu', app => { app.addTrackRegions = () => {}; app.contextMenu = { time: 35 }; app.splitAtContextMenu(); });
closesOn('restoreEdits', app => app.restoreEdits(app.snapshotEdits(), { rebuildRegions: false }));
closesOn('changing the release', app => app.changeRelease());
// the stale-form scenarios of the review: S1, S1b, S7 can no longer save onto another track
a = mk();
a.openTrackForm(0, 'edit');
a.onMappingSelect(0, { value: '1' });
a.submitTrackForm();
assert.strictEqual(a.selectedRelease.tracks[1].title, 'Two');
a = mk();
a.customMapping = [0, 1, 2, 3, 3];
a.detectedTracks[4].ignored = true;
a.openTrackForm(3, 'edit');
a.toggleTrackIgnored(a.detectedTracks[4]);
a.submitTrackForm();
assert.strictEqual(a.mappedTrack(4).title, 'Four');
// opening the add form and choosing Custom track again does not change the mapping, and the form stays
a = mk();
a.openTrackForm(1, 'add');
a.onMappingSelect(1, { value: 'custom' });
assert.strictEqual(a.trackForm, null, 'the same form toggled shut, as before');

// ---- positions already taken include a split work's umbrella position ----
const mkSub = () => ({ id: 5, artist: 'X', title: 'Y', tracks: [
    { position: 'B3', title: 'Before', duration: '2:00' },
    { position: 'B4', title: 'Suite', duration: '10:00', parts: [
        { position: 'B4a', title: 'I', duration: '5:00' }, { position: 'B4b', title: 'II', duration: '5:00' }] }] });
a = mk(mkSub(), 2);
a.selectedSides = ['B'];
assert.ok(a.releasePositions().has('B4a') && a.releasePositions().has('B4'), 'a folded work: umbrella and parts are taken');
assert.match(a.addCustomTrack(0, 'B4b', 'x'), /already on this release/);
a.setIndexUnfolded(a.indexTracks[0], true);
a.detectedTracks = [1, 2, 3].map(n => ({ number: n, start: n * 10, end: n * 10 + 9, ignored: false }));
a.customMapping = [0, 1, 2];
assert.ok(a.releasePositions().has('B4'), 'a split work: its umbrella position is still taken');
assert.notStrictEqual(a.suggestCustomPosition(1), 'B4');
assert.match(a.addCustomTrack(2, 'B4', 'Extra'), /already on this release/);

// ---- Keep as one track says when part renames are dropped ----
a = mk(mkSub(), 2);
a.selectedSides = ['B'];
a.setIndexUnfolded(a.indexTracks[0], true);
a.detectedTracks = [1, 2, 3].map(n => ({ number: n, start: n * 10, end: n * 10 + 9, ignored: false }));
a.customMapping = [0, 1, 2];
a.setIndexUnfolded(a.indexTracks[0], false);
assert.ok(!/renam/.test(a.toasts[a.toasts.length - 1].message), 'nothing renamed: the plain message');
a.setIndexUnfolded(a.indexTracks[0], true);
a.detectedTracks = [1, 2, 3].map(n => ({ number: n, start: n * 10, end: n * 10 + 9, ignored: false }));
a.customMapping = [0, 1, 2];
a.renameTrack(1, 'I renamed');
a.setIndexUnfolded(a.indexTracks[0], false);
assert.match(a.toasts[a.toasts.length - 1].message, /1 part rename was dropped/);

// ---- focus: the form's title (position for add) on open; the row's control after Save / Cancel / Escape ----
const focused = [];
global.document = { getElementById: id => ({ focus: () => focused.push(id) }) };
a = mk();
a.$nextTick = fn => fn();
a.openTrackForm(1, 'edit');
assert.deepStrictEqual(focused.splice(0), ['tf-title-1'], 'rename opens on the title');
a.closeTrackForm();
assert.deepStrictEqual(focused.splice(0), ['rename-track-1'], 'Cancel / Escape return to the Rename button');
a.openTrackForm(1, 'add');
assert.deepStrictEqual(focused.splice(0), ['tf-pos-1'], 'add opens on the position');
a.trackForm.title = 'Extra';
a.trackForm.position = 'B9';
a.submitTrackForm();
assert.deepStrictEqual(focused.splice(0), ['map-select-1'], 'Save from the dropdown returns to the dropdown');
a.openTrackForm(0, 'edit');
focused.length = 0;
a.trackForm.title = 'Uno';
a.submitTrackForm();
assert.deepStrictEqual(focused.splice(0), ['rename-track-0'], 'Save of a rename returns to the Rename button');
a.openTrackForm(0, 'edit');
focused.length = 0;
a.trackForm.title = '';
a.submitTrackForm();
assert.deepStrictEqual(focused, [], 'an error keeps the focus where it is');
delete global.document;

// ---- markup: visible form buttons, error tied to the inputs ----
const markup = fs.readFileSync(path.join(__dirname, '..', '..', 'backend', 'static', 'index.html'), 'utf8');
const formStart = markup.indexOf('data-testid="track-form"');
const formMarkup = markup.slice(formStart, markup.indexOf('</form>', formStart));
for (const label of ['closeTrackForm()', 'renameAllSharedTracks()', 'resetTrackTitle()', 'removeFormTrack()']) {
    const button = [...formMarkup.matchAll(/<button\b[^>]*>/g)].map(match => match[0]).find(tag => tag.includes(label));
    assert.ok(button && /\btrack-form-btn\b/.test(button), `${label} uses the bordered form button`);
    assert.ok(!/focus-primary/.test(button), `${label}: focus-primary would remove the ring`);
}
const css = markup.match(/\.track-form-btn\s*\{([^}]*)\}/)[1];
assert.ok(/border:\s*1px solid #6B6B67/.test(css), 'a border visible on the form background');
assert.ok(/\.track-form-btn:focus-visible/.test(markup), 'a focus ring');
assert.ok(/aria-describedby/.test(formMarkup) && /aria-invalid/.test(formMarkup), 'the error is tied to the inputs');
assert.ok(/:id="`tf-error-\$\{idx\}`"/.test(formMarkup));
assert.ok(/:id="`rename-track-\$\{idx\}`"/.test(markup) && /:id="`map-select-\$\{idx\}`"/.test(markup), 'focus targets exist');


// ---- round 3: a custom track is never sorted inside a split work, so merging never touches it ----
const mkSuite3 = () => ({ id: 7, artist: 'x', title: 'x', tracks: [
    { position: 'A1', title: 'Prelude', duration: '2:00' },
    { position: 'B1', title: 'Suite', duration: '15:00', parts: [
        { position: 'B1', title: 'I', duration: '5:00' }, { position: 'B2', title: 'II', duration: '5:00' }, { position: 'B3', title: 'III', duration: '5:00' }] },
    { position: 'B4', title: 'Encore', duration: '3:00' }] });
const flags = app => app.selectedRelease.tracks.map(t => t.position + (t.umbrella ? '*' : '') + (t.custom ? '+' : '') + (t.parts ? `[${t.parts.length}]` : '')).join(' ');
a = mk(mkSuite3(), 5);
a.selectedSides = ['A', 'B'];
a.setIndexUnfolded(a.indexTracks[0], true);
a.detectedTracks = [1, 2, 3, 4, 5].map(n => ({ number: n, start: n * 10, end: n * 10 + 9, ignored: false }));
a.customMapping = [0, 1, 2, 3, 4];
for (const position of ['B1a', 'B2.1', 'B2-1', 'B2a']) assert.strictEqual(a.addCustomTrack(0, position, `Mine ${position}`), '', position);
assert.strictEqual(flags(a), 'A1 B1* B2* B3* B1a+ B2a+ B2.1+ B2-1+ B4', 'after the whole work, before the next track');
assert.deepStrictEqual(a.indexTracks.map(e => [e.index, e.count, e.unfolded]), [[1, 3, true]]);
assert.deepStrictEqual(a.splitWorksOf(a.selectedRelease), ['B1']);
a.renameTrack(2, 'II renamed');
a.toasts = [];
a.setIndexUnfolded(a.indexTracks[0], false);
assert.strictEqual(flags(a), 'A1 B1[3] B1a+ B2a+ B2.1+ B2-1+ B4', 'merging keeps every custom track');
assert.deepStrictEqual(a.splitWorksOf(a.selectedRelease), []);
assert.match(a.toasts[a.toasts.length - 1].message, /1 part rename was dropped/);
assert.strictEqual(a.customTracksPayload().length, 4);
// Sub-numbered parts (A3.1-A3.3) sort by their work's position, like the server's one umbrella track:
// A3a goes after the work whether it is split or folded, so the table and TRACKNUMBER agree.
const mkDotted = () => ({ id: 8, artist: 'x', title: 'x', tracks: [
    { position: 'A1', title: 'One', duration: '2:00' },
    { position: 'A3', title: 'Work', duration: '9:00', parts: [
        { position: 'A3.1', title: 'I', duration: '3:00' }, { position: 'A3.2', title: 'II', duration: '3:00' },
        { position: 'A3.3', title: 'III', duration: '3:00' }] },
    { position: 'B1', title: 'Two', duration: '2:00' }] });
a = mk(mkDotted(), 5);
a.setIndexUnfolded(a.indexTracks[0], true);
a.customMapping = [0, 1, 2, 3, 4];
assert.strictEqual(a.addCustomTrack(4, 'A3a', 'Mine'), '');
assert.strictEqual(flags(a), 'A1 A3.1* A3.2* A3.3* A3a+ B1', 'split: after the work, as the server numbers it');
a.setIndexUnfolded(a.indexTracks[0], false);
assert.strictEqual(flags(a), 'A1 A3[3] A3a+ B1', 'merged back: still after the work');
a = mk(mkDotted(), 3);
a.customMapping = [0, 1, 2];
assert.strictEqual(a.addCustomTrack(2, 'A3a', 'Mine'), '');
assert.strictEqual(flags(a), 'A1 A3[3] A3a+ B1', 'folded: after the work too');
// moving a custom track (editCustomTrack) lands outside the work as well
a = mk(mkSuite3(), 5);
a.selectedSides = ['A', 'B'];
a.setIndexUnfolded(a.indexTracks[0], true);
a.detectedTracks = [1, 2, 3, 4, 5, 6].map(n => ({ number: n, start: n * 10, end: n * 10 + 9, ignored: false }));
a.customMapping = [0, 1, 2, 3, 4, 4];
assert.strictEqual(a.addCustomTrack(5, 'B5', 'Late'), '');
const customIdx = a.selectedRelease.tracks.findIndex(t => t.custom);
assert.strictEqual(a.editCustomTrack(customIdx, 'B2a', 'Moved'), '');
assert.strictEqual(flags(a), 'A1 B1* B2* B3* B2a+ B4');
// a split inside a release that already has customs keeps them out of the run
a = mk(mkSuite3(), 3);
a.selectedSides = ['A', 'B'];
a.addCustomTrack(0, 'B1a', 'Early');
a.setIndexUnfolded(a.indexTracks[0], true);
assert.strictEqual(flags(a), 'A1 B1* B2* B3* B1a+ B4');
a.setIndexUnfolded(a.indexTracks[0], false);
assert.strictEqual(flags(a), 'A1 B1[3] B1a+ B4');

// a custom track found between the parts anyway (state from before the sort rule) survives a merge
a = mk(mkSuite3(), 3);
a.selectedSides = ['A', 'B'];
a.setIndexUnfolded(a.indexTracks[0], true);
const stray = JSON.parse(JSON.stringify(a.selectedRelease));
stray.tracks.splice(2, 0, { position: 'B1a', title: 'Stray', duration: '', custom: true });
a.selectedRelease = stray;
assert.deepStrictEqual(a.indexTracks.map(e => [e.index, e.count]), [[1, 3]], 'the work still counts only its own parts');
a.setIndexUnfolded(a.indexTracks[0], false);
assert.strictEqual(flags(a), 'A1 B1[3] B1a+ B4', 'the stray custom track is kept, no part is orphaned');

// ---- round 3: an Undo of a borrow closes an open form (it re-points the mapping) ----
a = mk({ id: 77, artist: 'x', title: 'y', tracks: [
    { position: 'A1', title: 'One', duration: '' }, { position: 'A2', title: 'Two', duration: '' },
    { position: 'B1', title: 'Three', duration: '' }, { position: 'B2', title: 'Four', duration: '' }] }, 4);
a.selectedSides = ['A', 'B'];
a.suggestedSides = ['A', 'B'];
a.sidesSuggestionReason = 'default';
a.sidesTouched = false;
a.boundariesEdited = true;
a.clearExpectedMarkers = () => {};
a.rememberChoice = () => {};
a.donors = { ...a.donors, releaseId: 77 };
a.applyDonor({ release_id: 9, label: 'L', lengths: { 0: '9:00', 1: '9:00', 2: '2:30', 3: '2:30' }, positions: { 0: 'A1', 1: 'A2', 2: 'B1', 3: 'B2' } });
const borrowUndo = a.toasts[a.toasts.length - 1].id;
a.openTrackForm(0, 'edit');
assert.ok(a.trackForm);
a.runToastAction(borrowUndo);
assert.strictEqual(a.trackForm, null, 'the form was opened for the pre-Undo mapping');
assert.strictEqual(a.selectedRelease.tracks[0].duration, '');

// ---- round 3: focus retries on the next frame when the field is not visible yet ----
{
    const frames = [];
    const real = { raf: global.requestAnimationFrame };
    global.requestAnimationFrame = fn => frames.push(fn);
    let focusedCalls = 0;
    const field = { focus: () => { focusedCalls++; } };
    global.document = { getElementById: () => field, activeElement: null };
    a = mk();
    a.$nextTick = fn => fn();
    a.focusLater('tf-title-0');
    assert.strictEqual(focusedCalls, 1, 'tried at once');
    assert.strictEqual(frames.length, 1, 'and again on the next frame, since it did not take');
    frames[0]();
    assert.strictEqual(focusedCalls, 2);
    global.document.activeElement = field;
    a.focusLater('tf-title-0');
    assert.strictEqual(frames.length, 1, 'no retry once the field has the focus');
    delete global.document;
    if (real.raf === undefined) delete global.requestAnimationFrame; else global.requestAnimationFrame = real.raf;
}

// ---- the export request carries custom_tracks (nothing to start: only the request builder is read) ----
a = mk();
a.addCustomTrack(4, 'B5', 'Hidden Gem');
a.renameTrack(1, 'Deux');
assert.deepStrictEqual(a.buildExportRequest('f1', a.currentWorkspaceState(false)).custom_tracks,
    [{ position: 'A2', title: 'Deux' }, { position: 'B5', title: 'Hidden Gem' }]);
// a pydantic 422 reads as text, not "[object Object]"
assert.strictEqual(a.detailText([{ loc: ['body', 'custom_tracks', 0, 'position'], msg: 'String should match pattern' }]),
    'custom_tracks > 0 > position: String should match pattern');
assert.strictEqual(a.detailText('plain'), 'plain');
assert.strictEqual(a.detailText(undefined), '');
// a workspace restore keeps a rename's Undo honest: the workspace is saved by the Undo
a = mk();
a.renameTrack(0, 'Uno');
const savesBeforeUndo = a.saves;
click(a);
assert.ok(a.saves > savesBeforeUndo, 'Undo saves the workspace');

console.log('custom_tracks ok');
