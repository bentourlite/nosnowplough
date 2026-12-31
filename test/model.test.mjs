import test from 'node:test'; import assert from 'node:assert/strict';
import '../js/config.js'; import '../js/model.js'; import '../js/api.js';
const M = globalThis.SnowModel, A = globalThis.WeatherAPI;
const run = (days, f) => { const r = []; for (let d = 0; d < days; d++) for (let h = 0; h < 24; h++)
  r.push({ time: A.addDays('2027-01-01', d) + 'T' + String(h).padStart(2, '0') + ':00', t: -5, rh: 80, p: 0, gust: 15, wind: 8, cloud: 20, sw: h > 9 && h < 16 ? 250 : 0, ...f(d, h) }); return M.simulate(r); };
const base = d => d < 3 ? { p: 2 } : {};

test('wet bulb matches the published Stull example', () => assert.ok(Math.abs(M.wetBulb(20, 50) - 13.7) < 0.1));
test('phase: cold is snow, warm is rain, dry air helps snow', () => {
  assert.equal(M.splitPrecip(1, -5, 90).rain, 0); assert.equal(M.splitPrecip(1, 6, 90).cm, 0);
  assert.ok(M.splitPrecip(1, 2, 50).cm > M.splitPrecip(1, 2, 98).cm);
});
test('snowpack builds, settles, never goes negative', () => {
  const s = run(10, base); const peak = Math.max(...s.map(x => x.depth));
  assert.ok(peak > 80 && peak < 170, 'peak ' + peak); assert.ok(s.at(-1).depth < peak);
  assert.ok(run(30, d => d < 1 ? { p: 1 } : { t: 8 }).every(x => x.depth >= 0 && x.swe >= 0));
});
test('surfaces', () => {
  assert.equal(run(4, d => d < 3 ? { p: 2 } : {}).at(-15).surface, 'deep');
  assert.equal(run(14, base).at(-12).surface, 'packed');
  assert.equal(run(4, d => d < 3 ? { p: 2 } : { p: 1.5, t: 5 }).at(-1).surface, 'rain');
  assert.equal(run(4, d => ({ ...base(d), gust: 75 })).at(-15).surface, 'wind');
  assert.equal(run(12, (d, h) => d < 3 ? { p: 2 } : h > 10 && h < 17 ? { t: 6 } : { t: -6 }).at(-15).surface, 'firm');
  assert.equal(run(3, () => ({})).at(-1).surface, 'thin');
});
test('scores rank a powder day over rain, storm and bare ground', () => {
  const sc = f => M.daily(run(5, f)).at(-1).score, good = sc(base);
  for (const bad of [d => d < 3 ? { p: 2 } : { p: 1.5, t: 5 }, d => ({ ...base(d), gust: 100, cloud: 100, vis: 200 }), () => ({})]) assert.ok(good > sc(bad) + 25);
});
test('winters: runs from 1 Nov, stops at the first gap, higher is snowier', () => {
  const time = [], p = [], t = []; for (let i = 0; i < 60; i++) { time.push(A.addDays('2026-10-20', i)); p.push(i > 50 ? null : 5); t.push(0); }
  const d = { time, precipitation_sum: p, temperature_2m_mean: t }, a = M.winters(d, 0)[2026], b = M.winters(d, -3)[2026];
  assert.equal(a.length, 39); assert.ok(b.at(-1) > a.at(-1)); assert.ok(a.every((v, i) => !i || v >= a[i - 1]));
});
test('a leap day keeps the season index continuous', () => {
  const time = [], p = [], t = []; for (let i = 0; i < 182; i++) { time.push(A.addDays('2023-11-01', i)); p.push(1); t.push(-5); }
  const a = M.winters({ time, precipitation_sum: p, temperature_2m_mean: t }, 0)[2023];
  assert.equal(a.filter(M.num).length, 182);
});
