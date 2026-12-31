import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import '../js/config.js'; import '../js/model.js'; import '../js/api.js';
const { SnowModel: M, WeatherAPI: A, CONFIG: C } = globalThis;
const src = readFileSync(new URL('../data/snapshot.js', import.meta.url), 'utf8'), raw = JSON.parse(src.slice(src.indexOf('window.SNAPSHOT=') + 16).trim().replace(/;$/, ''));
test('saved data covers both sides, every altitude and ten full days', { skip: !raw }, () => {
  const day = A.nowThere(raw.fetchedAt).slice(0, 10); let n = 0;
  for (const s of C.sides) { let last = Infinity; for (const b of s.bands) {
    const rows = A.bandRows(raw, n); assert.equal(raw.forecast[n++].elevation, b.alt);
    // >= because 02:00 repeats when the clocks go back
    for (let i = 1; i < rows.length; i++) assert.ok(rows[i].time >= rows[i - 1].time, 'hours in order');
    const days = M.daily(M.simulate(rows)).filter(d => d.date >= day && d.complete); assert.ok(days.length >= C.forecastDays);
    for (const d of days) assert.ok(d.score >= 1 && d.score <= 100 && d.depth >= 0);
    const total = days.reduce((a, d) => a + d.snow, 0); assert.ok(total <= last * 1.02, 'lower down gets no more snow'); last = total;
  } }
});
