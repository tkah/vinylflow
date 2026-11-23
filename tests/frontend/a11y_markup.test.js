// Accessibility markup that upstream's index.html has (#86, #91, #94, #99): accessible names, pressed /
// selected / expanded states, keyboard-reachable result cards, focus rings and AA-contrast colours.
// Markup checks only; the colours' contrast ratios are in the CSS comments next to them.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const html = fs.readFileSync(path.join(__dirname, '..', '..', 'backend', 'static', 'index.html'), 'utf8');
const css = html.slice(html.indexOf('<style'), html.indexOf('</style>'));

/** The opening tag of the first element whose markup contains `marker` */
function tagWith(marker) {
    const at = html.indexOf(marker);
    assert.ok(at > 0, 'not found: ' + marker);
    return html.slice(html.lastIndexOf('<', at), html.indexOf('>', at) + 1);
}
const cssRule = selector => {
    const at = css.indexOf(selector + ' {');
    assert.ok(at >= 0, 'no CSS rule ' + selector);
    return css.slice(at, css.indexOf('}', at));
};

// ---- Add Files tabs ----
assert.ok(/role="tablist" aria-label="Where to add files from"/.test(html), 'tab list');
assert.ok(/role="tab" :aria-selected="importTab === 'folder'"/.test(html), 'folder tab');
assert.ok(/role="tab" :aria-selected="importTab === 'upload' \|\| !showFolderTab"/.test(html), 'upload tab');

// ---- Discogs search: a named field, keyboard-reachable result cards ----
assert.ok(/id="discogs-query"[^>]*aria-label="Search Discogs"/.test(html), 'search field name');
const card = tagWith('@click="chooseResult(result)"');
for (const part of ['role="button"', 'tabindex="0"', '@keydown.enter.self.prevent="chooseResult(result)"',
    '@keydown.space.self.prevent="chooseResult(result)"', ':aria-label="`Use ${result.artist} - ${result.title}`"']) {
    assert.ok(card.includes(part), 'result card: ' + part);
}

// ---- side picker: pressed state, label not in amber (2.1:1), match line #0A6B4B ----
const preset = tagWith('@click="applyPreset(preset.sides)"');
assert.ok(preset.includes(':aria-pressed="sidesEqualSelection(preset.sides)"'), 'preset pressed state');
assert.ok(!/[^-]color: #E5A100/.test(preset), 'a selected preset keeps dark text');
const chip = tagWith('@click="toggleSide(g.side)"');
assert.ok(chip.includes(':aria-pressed="selectedSides.includes(g.side)"'), 'side chip pressed state');
assert.ok(!/[^-]color: #E5A100/.test(chip), 'a selected chip keeps dark text');
assert.ok(!html.includes('style="color: #10B981;">✓ matches recording length'), 'no 2.4:1 green match line');
assert.strictEqual((html.match(/style="color: #0A6B4B;">✓ matches recording length/g) || []).length, 2, 'match lines');

// ---- track table rows ----
assert.ok(/title="Detected length minus Discogs length">Δ</.test(html), 'Δ header explained');
assert.ok(tagWith('@change="onMappingSelect(idx').includes('aria-label="Discogs track for this track"'), 'mapping select name');
assert.ok(tagWith("@click=\"auditionCut(idx, 'start')\"").includes('aria-label="Hear the start cut"'));
assert.ok(tagWith("@click=\"auditionCut(idx, 'end')\"").includes('aria-label="Hear the end cut"'));
assert.ok(tagWith('@click="toggleTrackPlay(idx)"').includes(":aria-label=\"(isPlaying && playheadIdx === idx) ? 'Pause' : 'Play this track'\""));
assert.ok(tagWith('@click="track.editing = !track.editing"').includes(':aria-expanded="!!track.editing"'));
assert.ok(tagWith('@click="toggleTrackIgnored(track)"').includes(':aria-pressed="!!track.ignored"'));
for (const marker of ["@click=\"auditionCut(idx, 'start')\"", "@click=\"auditionCut(idx, 'end')\"",
    '@click="track.editing = !track.editing"', '@click="toggleTrackIgnored(track)"']) {
    assert.ok(/class="track-btn"/.test(tagWith(marker)), 'row button uses .track-btn (hover, disabled, focus ring): ' + marker);
}

// ---- CSS: focus rings, hover/disabled states, contrast ----
assert.ok(/outline: 2px solid #1E1E1E/.test(cssRule('.track-btn:focus-visible, .track-field:focus-visible, .play-btn:focus-visible')));
assert.ok(/background-color: #E2E0DA/.test(cssRule('.track-btn:hover:not(:disabled)')));
assert.ok(/opacity: 0.5/.test(cssRule('.track-btn:disabled')));
assert.ok(/outline: 3px solid #1E1E1E/.test(cssRule('.album-card:focus-visible')));
assert.ok(/outline: 2px solid #1E1E1E/.test(cssRule('.toast-action:focus-visible, .toast-close:focus-visible')));
assert.ok(/color: #5C4000/.test(cssRule('.toast-action:hover')));
assert.ok(/color: #5C5C58/.test(cssRule('.toast-close')), 'close button 6.6:1, not #8A8A86 (3.3:1)');
for (const [type, colour] of [['info', '#5C5C58'], ['success', '#0B6B4A'], ['warning', '#8A5F00'], ['error', '#A32A1F']]) {
    assert.ok(css.includes(`.toast-${type} { border-left-color: ${colour}`), `toast-${type} border ${colour} (3:1+)`);
}

console.log('a11y markup ok');
