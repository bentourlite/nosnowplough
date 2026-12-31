// Snow model: turns raw hourly weather into snowfall, snowpack, surface type and a ski score.
// Pure functions, no DOM and no network. Runs in the browser and in Node (see test/).
(function (root) {
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  // piecewise-linear lookup: pts = [[x, y], ...] with x ascending
  const lerp = (x, pts) => {
    if (x <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) {
      const [x1, y1] = pts[i], [x0, y0] = pts[i - 1];
      if (x <= x1) return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
    }
    return pts[pts.length - 1][1];
  };
  const num = v => typeof v === 'number' && Number.isFinite(v);

  // Wet-bulb temperature from air temperature (C) and relative humidity (%), Stull 2011.
  function wetBulb(t, rh) {
    const r = clamp(rh, 5, 99);
    return t * Math.atan(0.151977 * Math.sqrt(r + 8.313659)) + Math.atan(t + r) - Math.atan(r - 1.676331)
      + 0.00391838 * Math.pow(r, 1.5) * Math.atan(0.023101 * r) - 4.686035;
  }
  // Share of precipitation falling as snow. All snow at wet-bulb 0 C, all rain at 1.5 C.
  const snowShare = tw => clamp((1.5 - tw) / 1.5, 0, 1);
  // Centimetres of fresh snow per millimetre of water: heavy near 0 C, light when cold.
  const fluff = t => lerp(t, [[-18, 1.3], [-12, 1.5], [-6, 1.15], [-2, 0.9], [0, 0.75], [1.5, 0.6]]);

  function splitPrecip(p, t, rh) {
    const share = snowShare(wetBulb(t, num(rh) ? rh : 85));
    const swe = p * share;
    return { swe, rain: p - swe, cm: swe * fluff(t) };
  }

  const SURFACES = {
    deep:   { label: 'Deep fresh snow', later: 'deep and fresh', score: 97 },
    fresh:  { label: 'Fresh snow', later: 'fresh', score: 90 },
    packed: { label: 'Cold packed snow', later: 'packed', score: 80 },
    spring: { label: 'Soft spring snow', later: 'soft', score: 70 },
    wind:   { label: 'Wind-packed snow', later: 'wind-packed', score: 62 },
    firm:   { label: 'Firm refrozen snow', later: 'refrozen', score: 45 },
    slush:  { label: 'Heavy wet snow', later: 'heavy and wet', score: 38 },
    rain:   { label: 'Rain-soaked snow', later: 'rain-soaked', score: 18 },
    thin:   { label: 'Too little snow', later: 'too thin', score: 5 },
  };

  // Runs the season hour by hour. rows: [{time, t, rh, p, gust, cloud, sw, ...}] in order.
  // Returns the same rows with snowfall, depth and surface type added.
  function simulate(rows) {
    let swe = 0, depth = 0;            // snowpack: mm of water, cm
    let fresh = 0, liquid = 0, crust = 0; // top layer: cm new, mm liquid water, mm refrozen
    const windy = [], rains = [];
    return rows.map(r => {
      const t = num(r.t) ? r.t : 0, p = num(r.p) ? Math.max(0, r.p) : 0;
      const gust = num(r.gust) ? r.gust : 0, cloud = num(r.cloud) ? r.cloud : 60, sw = num(r.sw) ? r.sw : 0;
      const s = splitPrecip(p, t, r.rh);

      // 1. new snow on top
      swe += s.swe; depth += s.cm; fresh += s.cm;
      if (s.cm > 0) { crust *= Math.exp(-s.cm / 8); liquid *= Math.exp(-s.cm / 8); }

      // 2. melt: degree-day factor rising from 3 (Dec) to 5.5 mm/C/day (late spring), plus strong sun
      const month = +r.time.slice(5, 7);
      const ddf = month >= 4 && month <= 9 ? 5.5 : month === 3 ? 4.3 : 3;
      const melt = Math.min(swe, Math.max(0, t) * ddf / 24 + (t > -2 ? Math.max(0, sw - 350) * 0.0008 : 0));
      if (depth > 0 && swe > 0) depth -= depth * melt / swe;
      swe -= melt;

      // 3. settling: density relaxes towards 330 kg/m3 dry, 430 wet
      if (swe > 0.5 && depth > 0) {
        const rho = swe / depth * 100, wet = melt > 0 || s.rain > 0.1, max = wet ? 430 : 330;
        if (rho < max) depth = swe / (rho + (max - rho) * (wet ? 0.012 : 0.0035)) * 100;
      } else { swe = 0; depth = 0; }

      // 4. top-layer wetness, refreezing and ageing
      liquid = Math.min(8, liquid + melt + s.rain);
      const surfaceT = t - (sw < 20 ? 3 * (1 - cloud / 100) : 0); // clear nights cool the surface
      if (surfaceT < 0 && liquid > 0) {
        const f = Math.min(liquid, -surfaceT * 0.2);
        liquid -= f; crust = Math.min(10, crust + f);
      }
      if (liquid > 0.5) { fresh *= 0.88; if (t > 0) crust *= 0.9; }
      fresh *= Math.exp(-1 / 60);
      crust *= Math.exp(-1 / 110);
      if (depth === 0) { fresh = 0; liquid = 0; crust = 0; }
      windy.push(gust >= 50 && t < 1 ? 1 : 0); if (windy.length > 24) windy.shift();
      rains.push(s.rain); if (rains.length > 3) rains.shift();
      const windHours = windy.reduce((a, b) => a + b, 0), rain3 = rains.reduce((a, b) => a + b, 0);

      const surface = depth < 10 ? 'thin'
        : rain3 >= 0.6 ? 'rain'
        : liquid >= 2.5 ? 'slush'
        : liquid > 0.4 ? 'spring'
        : fresh >= 4 ? (windHours >= 5 ? 'wind' : fresh >= 15 ? 'deep' : 'fresh')
        : crust >= 1.2 ? 'firm' : 'packed';
      return { ...r, snow: s.cm, rain: s.rain, swe, depth, surface };
    });
  }

  const coverScore = d => lerp(d, [[8, 3], [20, 15], [40, 55], [70, 82], [110, 100]]);
  const windScore = g => lerp(g, [[35, 100], [50, 82], [65, 50], [80, 20], [100, 5]]);
  function skyScore(h) {
    let s = 100 - 0.3 * (num(h.cloud) ? h.cloud : 60);
    if (num(h.vis)) s = Math.min(s, lerp(h.vis, [[100, 20], [500, 40], [2000, 65], [6000, 100]]));
    s -= Math.min(30, (h.p || 0) * 12);
    const chill = windChill(h.t, h.wind);
    if (chill < -15) s -= Math.min(25, (-15 - chill) * 2);
    return clamp(s, 5, 100);
  }
  function windChill(t, v) {
    if (!num(t)) return NaN;
    if (!(v > 4.8) || t > 10) return t;
    const k = Math.pow(v, 0.16); return 13.12 + 0.6215 * t - 11.37 * k + 0.3965 * t * k;
  }
  const WEIGHTS = { surface: 0.45, cover: 0.2, sky: 0.2, wind: 0.15 };
  // Weighted geometric mean, so one very bad part (no snow, storm wind) drags the total down.
  function combine(parts) {
    let s = 0;
    for (const k in WEIGHTS) s += WEIGHTS[k] * Math.log(Math.max(3, parts[k]));
    return Math.round(Math.exp(s));
  }
  const grade = s => s >= 80 ? 'Excellent' : s >= 65 ? 'Good' : s >= 45 ? 'Fair' : 'Poor';

  const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN;
  const mode = a => { const c = {}; let b = a[0]; for (const x of a) { c[x] = (c[x] || 0) + 1; if (c[x] > c[b]) b = x; } return b; };
  const sum = (a, k) => a.reduce((x, r) => x + (r[k] || 0), 0);
  const vals = (a, k) => a.map(r => r[k]).filter(num);

  // Groups simulated hours into days. Skiing hours are 09:00 to 16:59.
  function daily(hours) {
    const by = new Map();
    hours.forEach((h, i) => { const d = h.time.slice(0, 10); if (!by.has(d)) by.set(d, []); by.get(d).push({ ...h, i }); });
    return [...by].map(([date, hs]) => {
      const hr = h => +h.time.slice(11, 13);
      const ski = hs.filter(h => hr(h) >= 9 && hr(h) <= 16);
      const complete = hs.length >= 23 && vals(hs, 't').length >= 22 && vals(hs, 'p').length >= 22 && ski.length === 8;
      const out = { date, hours: hs, complete, snow: sum(hs, 'snow'), rain: sum(hs, 'rain'),
        tMin: Math.min(...vals(hs, 't')), tMax: Math.max(...vals(hs, 't')) };
      if (!ski.length) return out;
      const first = ski[0].i;
      out.fresh24 = sum(hours.slice(Math.max(0, first - 24), first), 'snow');
      out.fresh72 = sum(hours.slice(Math.max(0, first - 72), first), 'snow');
      out.depth = ski[0].depth;
      out.gust = Math.max(0, ...vals(ski, 'gust'));
      out.cloud = mean(vals(ski, 'cloud'));
      out.am = mode(ski.filter(h => hr(h) < 12).map(h => h.surface)) || ski[0].surface;
      out.pm = mode(ski.filter(h => hr(h) >= 13).map(h => h.surface)) || out.am;
      out.parts = {
        surface: Math.round(mean(ski.map(h => SURFACES[h.surface].score))),
        cover: Math.round(coverScore(out.depth)),
        sky: Math.round(mean(ski.map(skyScore))),
        wind: Math.round(mean(ski.map(h => windScore(num(h.gust) ? h.gust : 30)))),
      };
      out.score = combine(out.parts);
      return out;
    });
  }

  // Season totals from daily values: running snowfall (cm) for each winter, 1 Nov to 30 Apr.
  // dT shifts the temperature to another altitude.
  function winters(d, dT) {
    const out = {};
    d.time.forEach((date, i) => {
      const y = +date.slice(0, 4), m = +date.slice(5, 7);
      if (m > 4 && m < 11) return;
      const p = d.precipitation_sum[i], t0 = d.temperature_2m_mean[i];
      const w = m >= 11 ? y : y - 1, a = out[w] || (out[w] = []);
      if (!num(p) || !num(t0) || a.ended) { a.ended = true; return; }
      const t = t0 + dT, share = clamp((2.5 - t) / 3, 0, 1);
      const day = Math.round((Date.UTC(y, m - 1, +date.slice(8)) - Date.UTC(w, 10, 1)) / 864e5);
      a[day] = (day ? a[day - 1] ?? 0 : 0) + p * share * fluff(Math.min(t, 1));
    });
    for (const w in out) delete out[w].ended;
    return out;
  }

  root.SnowModel = { wetBulb, snowShare, fluff, splitPrecip, simulate, daily, winters, grade, combine, windChill,
    coverScore, windScore, skyScore, SURFACES, WEIGHTS, lerp, clamp, num, mean };
})(typeof window === 'undefined' ? globalThis : window);
