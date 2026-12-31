import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs'; import vm from 'node:vm';
await import('../js/live.js'); const L = globalThis.Live;
const box = { window: {} }; vm.runInNewContext(readFileSync(new URL('../js/terrain.js', import.meta.url), 'utf8'), box); const T = box.window.TERRAIN;
const keys = new Set([...T.map.runs.map(r => L.key(0, r[1])), ...T.map.lifts.map(r => L.key(1, r[0]))]);
test('resort names find their line on the map', () => {
  for (const [name, cat] of [['TSD MOTTET', 'lifts'], ['TC PLANCHAMP', 'lifts'], ['TSD BIOLLENE', 'lifts'], ['TK DE LA VALETTE', 'lifts'], ['TELEBOURG', 'lifts'], ['CREVE TETE', 'slopes'], ['MALATRAI A', 'slopes'], ['FULLY', 'slopes'], ['ROCHER', 'slopes'], ['FREERIDE DU GOLLET', 'slopes'], ['EAU ROUSSE', 'slopes'], ['LIAISON ROCHER - COTE SOLEIL', 'slopes']])
    assert.ok(keys.has(L.listItem('x', name, cat, 'open').key), name);
});
test('every Saint-François lift, and nearly every run, is on the map', () => {
  const miss = Object.keys(L.FAR).filter(id => !keys.has(L.farItem(id, 'open').key)).map(id => L.FAR[id][1]);
  assert.deepEqual(miss.sort(), ['Chemin des Inversaires', 'La Longchamp']);
});
test('a lift and a run with the same name stay apart', () => assert.notEqual(L.key(1, 'TSD BIOLLENE'), L.key(0, 'BIOLLENE')));
test('no two feed entries claim the same Saint-François line', () => { const k = Object.keys(L.FAR).map(id => L.farItem(id, null).key); assert.equal(new Set(k).size, k.length); });
test('times, including noon and midnight', () => {
  assert.equal(+L.stamp('Updated on 12/31/2026 12:32 PM'), +new Date(2026, 11, 31, 12, 32)); assert.equal(+L.stamp('1/2/2027 12:05 AM'), +new Date(2027, 0, 2, 0, 5));
  assert.equal(+L.stamp('1/2/2027 03:05 PM'), +new Date(2027, 0, 2, 15, 5)); assert.equal(+L.stamp('12/31/2026'), +new Date(2026, 11, 31)); assert.equal(L.stamp('soon'), null);
});
test('reasons are translated when known, kept when not', () => { assert.equal(L.note('VENT VIOLENT - PAS DE PIETONS'), 'Violent wind - no pedestrians'); assert.equal(L.note('Manque neige'), 'Not enough snow'); assert.equal(L.note('RETOUR PAR LA TELECABINE'), 'Retour par la telecabine'); assert.equal(L.note(''), ''); });
