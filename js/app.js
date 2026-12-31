{
const C = CONFIG, M = SnowModel, A = WeatherAPI, { chart, table, esc, niceMax } = Charts;
const $ = id => document.getElementById(id), num = M.num;
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
const LOC = 'en-GB', D = iso => new Date(iso.slice(0, 10) + 'T12:00Z');
const fmt = (iso, o) => new Intl.DateTimeFormat(LOC, { timeZone: 'UTC', ...o }).format(D(iso));
const longDay = iso => fmt(iso, { weekday: 'long', day: 'numeric', month: 'long' }), shortDay = iso => fmt(iso, { day: 'numeric', month: 'short' });
const alt = m => Math.round(m).toLocaleString('en-GB') + ' m', deg = t => num(t) ? (Math.round(t) || 0).toString().replace('-', '−') + '°' : 'no data';
const cm = v => v < 0.1 ? '0 cm' : v < 1 ? 'under 1 cm' : Math.round(v) + ' cm';
const S = M.SURFACES, low = k => S[k].label.toLowerCase(), cap = s => s[0].toUpperCase() + s.slice(1);

let data = null;                       // {sides:[{...side, bands:[{...band,hours,days,by}]}], days, today, raw}
const pref = store.get('vs-pref') || {};
let sel = { side: C.sides[pref.side] ? pref.side : 0, band: pref.band in [0, 1, 2] ? pref.band : 1, day: null, hour: 11, pistes: pref.pistes !== false };
const keepPref = () => store.set('vs-pref', { side: sel.side, band: sel.band, pistes: sel.pistes });

// ---------- build everything the page shows from the raw responses ----------
function build(raw) {
  const today = A.nowThere().slice(0, 10); let n = 0;
  const sides = C.sides.map(s => ({ ...s, bands: s.bands.map((b, i) => { const hours = M.simulate(A.bandRows(raw, n++)), days = M.daily(hours); return { ...b, x: TERRAIN[s.view].bands[i], hours, days, by: new Map(days.map(d => [d.date, d])) }; }) }));
  const days = sides[0].bands[1].days.filter(d => d.date >= today && d.complete && d.score != null).slice(0, C.forecastDays).map(d => d.date);
  if (!days.length) throw new Error('The saved forecast is too old to use');
  return { raw, sides, days, today };
}
const side = () => data.sides[sel.side], bandsNow = () => side().bands;
// temperature shift from the mid-mountain altitude a series was fetched at
const lapse = from => (from - bandsNow()[sel.band].alt) * 0.0065;
function modelDays(date) { // cm per model for a date at the chosen altitude, null where the model stops short
  const m0 = data.raw.models && data.raw.models[sel.side], h = m0 && m0.hourly, dT = lapse(side().bands[1].alt); if (!h) return C.models.map(() => null);
  return C.models.map(m => {
    const t = h['temperature_2m_' + m.id], p = h['precipitation_' + m.id], r = h['relative_humidity_2m_' + m.id]; if (!t || !p) return null;
    let s = 0, n = 0; h.time.forEach((x, i) => { if (x.slice(0, 10) === date && num(t[i]) && num(p[i])) { n++; s += M.splitPrecip(p[i], t[i] + dT, r && r[i]).cm; } });
    return n >= 22 ? s : null;
  });
}
const band = () => bandsNow()[sel.band], day = (b = band()) => b.by.get(sel.day), hourOf = b => day(b).hours[Math.min(sel.hour, day(b).hours.length - 1)];
const liftState = date => date < side().season.open ? 'before' : date > side().season.close ? 'after' : 'open';

// ---------- hero ----------
const pics = {}; // decoded pixels for each picture
function load(key, src, done) { const im = new Image(); im.onload = () => { const cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height; const x = cv.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0); pics[key] = { cv, x, w: im.width, h: im.height, px: x.getImageData(0, 0, im.width, im.height).data.slice() }; done(); }; im.src = src; }
for (const c of C.sides) load(c.view, TERRAIN[c.view].src, () => data && side().view === c.view && hero());
load('map', TERRAIN.map.src, () => data && map()); load('mapz', TERRAIN.map.height, () => data && map());
const isDark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const css = c => `rgb(${c.map(Math.round).join()})`;
// colour of one ground pixel: s = light 0..1, z = altitude, d = snow depth in cm
function ground(s, z, d, night) {
  const tree = M.clamp((1950 - z) / 350, 0, 1), k = night ? .62 : 1, lo = night ? [12, 30, 66] : [74, 112, 172], hi = night ? [176, 200, 232] : [255, 255, 255];
  const gl = mix([52, 48, 44], [14, 34, 30], tree), gh = mix([150, 138, 116], [92, 108, 70], tree), cover = M.clamp((d - 4 - (1 - s) * 22) / 14, 0, 1), sn = Math.min(1, Math.pow(s, 1.35) * 1.04);
  return [0, 1, 2].map(q => { const g = (gl[q] + (gh[q] - gl[q]) * s) * k; return g + (lo[q] + (hi[q] - lo[q]) * sn - g) * cover; });
}
function freezing() {
  const bs = bandsNow(); if (num(hourOf(bs[0]).fl)) return hourOf(bs[0]).fl;
  const pts = bs.map(b => [b.alt, hourOf(b).t]).filter(p => num(p[1])).reverse(); if (pts.length < 2) return null;
  for (let i = pts.length - 1; i > 0; i--) if (pts[i][1] <= 0 && pts[i - 1][1] > 0) return pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * pts[i - 1][1] / (pts[i - 1][1] - pts[i][1]);
  return pts[0][1] <= 0 ? pts[0][0] + pts[0][1] / 0.0065 : pts.at(-1)[0] + pts.at(-1)[1] / 0.0065;
}
function hero() {
  const V = TERRAIN[side().view], bs = bandsNow(), pic = pics[side().view], hs = bs.map(hourOf), dark = isDark(), cloud = (num(hs[0].cloud) ? hs[0].cloud : 50) / 100, night = hs[0].sw < 5 || dark;
  const sky = night ? [mix([6, 18, 44], [26, 34, 48], cloud), mix([44, 78, 134], [70, 84, 104], cloud)] : [mix([15, 78, 170], [62, 82, 108], cloud), mix([140, 196, 242], [176, 190, 204], cloud)];
  $('hero').dataset.side = side().id; $('hero').style.setProperty('--sky1', css(sky[0])); $('hero').style.setProperty('--sky2', css(sky[1]));
  const cv = $('bowl'), W = cv.clientWidth, H = cv.clientHeight, dpr = Math.min(2, devicePixelRatio || 1), narrow = W <= 900;
  cv.width = W * dpr; cv.height = H * dpr; const g = cv.getContext('2d'); g.scale(dpr, dpr);
  const mh = H * (narrow ? .9 : .84), mt = H - mh, mw = Math.max(W, mh * 2.1), mx = narrow ? Math.min(0, Math.max(W - mw, W * .1 - mw * Math.min(...bs.map(b => b.x)))) : (W - mw) / 2;
  const y = z => mt + mh * (V.top - z) / (V.top - V.bottom);
  if (pic) {
    const { w, h, px: src, cv: off, x: out } = pic, im = out.createImageData(w, h), px = im.data, pts = bs.map((b, i) => [b.alt, hs[i].depth]).reverse(), base = night ? [12, 30, 66] : [74, 112, 172];
    for (let r = 0; r < h; r++) {
      const z = V.top - (r + .5) / h * (V.top - V.bottom), d = M.lerp(z, pts), haze = M.clamp((V.bottom + 90 - z) / 90, 0, 1) * .35;
      const lut = Array.from({ length: 64 }, (_, i) => mix(ground(i / 63, z, d, night), base, haze));
      for (let c = 0; c < w; c++) { const i = (r * w + c) * 4, a = src[i + 3]; if (!a) continue; const q = lut[src[i] >> 2]; px[i] = q[0]; px[i + 1] = q[1]; px[i + 2] = q[2]; px[i + 3] = a; }
    }
    out.putImageData(im, 0, 0); g.imageSmoothingQuality = 'high'; g.drawImage(off, mx, mt, mw, mh);
  }
  $('runs').innerHTML = sel.pistes ? overlay(V, u => mx + u * mw, y) : '';
  // falling snow or rain, decided at each height
  const p = Math.max(...hs.map(h => h.p || 0));
  if (p >= .1) {
    let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const tw = bs.map((b, i) => [b.alt, M.wetBulb(hs[i].t, hs[i].rh ?? 85)]).reverse(), n = Math.min(520, 90 + p * 160) * W / 1200;
    for (let i = 0; i < n; i++) {
      const X = rnd() * W, Y = rnd() * H, z = V.top - (Y - mt) / mh * (V.top - V.bottom), isSnow = rnd() < M.snowShare(M.lerp(z, tw));
      g.beginPath(); if (isSnow) { g.fillStyle = '#ffffffd9'; g.arc(X, Y, 1 + rnd() * 1.8, 0, 7); g.fill(); } else { g.strokeStyle = '#d6e6ffb0'; g.lineWidth = 1.2; g.moveTo(X, Y); g.lineTo(X - 3, Y + 11); g.stroke(); }
    }
  }
  const fl = freezing(), marks = $('marks');
  let html = bs.map((b, i) => { const X = mx + b.x * mw; return `<button type="button" class="mark${X > W - 200 ? ' flip' : ''}" data-band="${i}" aria-pressed="${i === sel.band}" style="left:${X}px;top:${y(b.alt)}px"><span><b>${alt(b.alt)}</b> ${deg(hs[i].t)}, ${cm(hs[i].depth)} deep</span></button>`; }).join('');
  if (num(fl)) { const hiZ = fl > V.top, loZ = fl < V.bottom, Y = hiZ ? 0 : loZ ? H : y(fl);
    html = `<div id="zero" class="${hiZ ? 'off high' : loZ ? 'off low' : bs.some(b => y(b.alt) - Y > -16 && y(b.alt) - Y < 48) ? 'up' : ''}" style="top:${Y}px${!narrow && !hiZ && !loZ && Y < H * .5 ? ';left:' + (sel.side ? 68 : 50) + '%' : ''}"><span>${loZ ? 'Freezing down to the valley' : 'Freezing level ' + alt(Math.round(fl / 50) * 50)}</span></div>` + html; }
  marks.innerHTML = html;
  marks.querySelectorAll('.mark').forEach(b => b.onclick = () => setBand(+b.dataset.band));
  cv.setAttribute('aria-label', `The ${side().label} side looking ${side().looking} at ${String(sel.hour).padStart(2, '0')}:00. ` + bs.map((b, i) => `${alt(b.alt)}: ${deg(hs[i].t)}, ${cm(hs[i].depth)} of snow`).join('. '));
}
// ---------- live status ----------
let live = null, byKey = new Map(); // live: null loading, false unavailable, or the latest reading
const parisDay = d => new Intl.DateTimeFormat('sv-SE', { timeZone: C.tz }).format(d);
const liveNow = () => live && live.updated && parisDay(live.updated) === A.nowThere().slice(0, 10) && navigator.onLine !== false; // yesterday's status is not status
const shownLive = () => liveNow() && sel.day === data.today;
const group = x => x.state ? Live.STATE[x.state][0] : 'none', stateWord = x => x.state ? Live.STATE[x.state][1] : 'No report';
const liveOf = (lift, name) => name ? byKey.get(Live.key(lift, name)) : null;
const count = (k, lift) => { const a = live.items.filter(x => x.side === k && x.cat === (lift ? 'lifts' : 'slopes')), n = g => a.filter(x => group(x) === g).length; return { all: a.length, open: n('open'), wait: n('wait'), closed: n('closed'), none: n('none') }; };
const spelt = new Map(); for (const [lift, a] of [[1, TERRAIN.map.lifts.map(l => l[0])], [0, TERRAIN.map.runs.map(r => r[1])]]) for (const n of a) if (n && !/^Le[A-Z]/.test(n)) spelt.set((lift ? 'L:' : 'R:') + Live.norm(n), cap(n));
const link = () => live.links.find(x => /francois/i.test(x.id));
function setLive(x) {
  live = x; byKey = new Map();
  if (live) for (const i of live.items) if (spelt.has(i.key)) i.name = spelt.get(i.key); // proper accents, from the map
  if (live) for (const i of live.items) if (i.cat === 'lifts' || i.cat === 'slopes') byKey.set(i.key, i);
  if (data) { liveView(); words(); hero(); map(); }
}
function liveView() {
  const on = liveNow(), page = `<a href="${C.live.page}">the resort’s own page</a>`; $('livebody').hidden = !on;
  for (const k of document.querySelectorAll('.livekey')) { k.hidden = !(shownLive() && sel.pistes); k.innerHTML = '<span><i class="k-open"></i>Open</span><span><i class="k-wait"></i>Expected or paused</span><span><i class="k-closed"></i>Closed</span><span><i class="k-none"></i>No report</span>'; }
  if (!on) {
    $('livehead').textContent = 'Lifts and pistes now';
    $('livesub').innerHTML = live === null ? 'Loading status from the resort…' : live && navigator.onLine !== false ? `The resort has not updated its status today. Check ${page}.` : `Live status cannot load here. Check ${page}.`; return;
  }
  const t = new Intl.DateTimeFormat(LOC, { timeZone: C.tz, hour: '2-digit', minute: '2-digit' }).format(live.updated), l = link(), lg = l && group(l), sum = [0, 1].map(k => count(k, 1)), up = sum[0].open + sum[1].open, tot = sum[0].all + sum[1].all;
  $('livehead').textContent = `${up} of ${tot} lifts open` + (lg === 'open' ? ', and the two sides are linked' : lg === 'closed' ? ', and the link between the sides is closed' : lg === 'wait' ? ', and the link between the sides is waiting' : '');
  $('livesub').innerHTML = `The resort’s status at ${t}, resort time. This part updates by itself.`;
  const row = (n, c) => `<div class="part"><div><b>${n}</b><span>${c.open} of ${c.all} open</span></div><div class="meter split"><i class="k-open" style="width:${c.open / c.all * 100}%"></i><i class="k-wait" style="width:${c.wait / c.all * 100}%"></i></div><small>${[c.wait && c.wait + ' expected or paused', c.closed && c.closed + ' closed', c.none && c.none + ' without a report'].filter(Boolean).join(', ') || 'All open'}</small></div>`;
  $('livesides').innerHTML = C.sides.map((x, k) => { const a = count(k, 1), b = count(k, 0); return `<div><h3>${x.label}</h3>${a.all ? row('Lifts', a) + row('Pistes', b) : `<p>No report for this side right now. Check ${page}.</p>`}</div>`; }).join('');
  const tag = x => `<span class="tag ${group(x)}">${stateWord(x)}</span>`, more = x => [x.note, x.cat !== 'slopes' && x.hours].filter(Boolean).join('. '), small = t => t ? `<small>${esc(t)}</small>` : '';
  const guess = z => { const b = data.sides[0].bands.find(b => b.alt === z), d = b && b.by.get(data.today); return d ? `This page estimates ${cm(d.depth)}.` : ''; };
  const NAMES = { 'ST-FRANCOIS': 'Saint-François-Longchamp', DOUCYCOMBELOUVIERE: 'Doucy-Combelouvière', 'LA-CHARMETTE': 'Le Pré' };
  $('livelinks').innerHTML = live.links.length ? `<table class="st">${live.links.map(x => `<tr><td><b>${esc(NAMES[x.id] || x.name)}</b>${small(more(x))}</td><td>${tag(x)}</td></tr>`).join('')}</table>` : '<p>No report.</p>';
  $('reported').innerHTML = (live.snow.length ? `<h3>Measured by the resort</h3><table class="st">${live.snow.map(s => `<tr><td><b>${alt(s.alt)}, Valmorel</b>${small([s.fresh != null && s.on ? `Last snowfall ${s.fresh} cm, ${shortDay(parisDay(new Date(+s.on + 432e5)))}.` : '', guess(s.alt)].filter(Boolean).join(' '))}</td><td>${s.depth} cm deep</td></tr>`).join('')}</table>` : '')
    + (live.avalanche ? `<h3 class="gap">Avalanche danger</h3><p><b>${live.avalanche.level} out of 5</b>${live.avalanche.word ? ', ' + esc(live.avalanche.word) : ''}, as shown by the resort. <a href="https://meteofrance.com/meteo-montagne">Read the full bulletin</a>.</p>` : '');
  const ord = { open: 0, wait: 1, closed: 2, none: 3 };
  $('livelist').innerHTML = C.sides.map((x, k) => `<div><h3>${x.label}</h3><table class="st">${['lifts', 'slopes'].map(c => { const a = live.items.filter(i => i.side === k && i.cat === c).sort((p, q) => ord[group(p)] - ord[group(q)] || p.name.localeCompare(q.name, 'fr')); return a.length ? `<tr class="group"><th colspan="2">${c === 'lifts' ? 'Lifts' : 'Pistes'}</th></tr>` + a.map(i => `<tr><td>${esc(i.name)}${i.type ? ', ' + i.type : ''}${small(more(i))}</td><td>${tag(i)}</td></tr>`).join('') : ''; }).join('')}</table></div>`).join('');
}
const RUN = ['Green', 'Blue', 'Red', 'Black'];
function overlay(V, X, Y) {
  const d = l => { let p = ''; for (let i = 0; i < l.length; i += 2) p += (i ? 'L' : 'M') + X(l[i]).toFixed(1) + ',' + Y(l[i + 1]).toFixed(1); return p; };
  const on = shownLive(), at = (lift, n) => { const x = on && liveOf(lift, n); return on ? ' s-' + (x ? group(x) : 'none') : ''; };
  const say = (lift, n) => { if (!on) return ''; const x = liveOf(lift, n); return x ? '. ' + [stateWord(x), x.note, x.hours].filter(Boolean).join('. ') : '. No status report'; };
  const runs = V.runs.map(([c, n, ls]) => { const p = ls.map(d).join(''); return [c, n, p, at(0, n)]; }).sort((a, b) => (a[3] === ' s-open') - (b[3] === ' s-open'));
  return V.lifts.map(([n, ls]) => `<path class="lift${at(1, n)}" d="${ls.map(d).join('')}"/>`).join('') + runs.map(([, , p, s]) => `<path class="halo${s}" d="${p}"/>`).join('') + runs.map(([c, , p, s]) => `<path class="r${c}${s}" d="${p}"/>`).join('')
    + V.lifts.map(([n, ls]) => `<path class="hit" data-n="${esc(n || 'Unnamed lift')}" data-k="${esc('Lift' + say(1, n))}" d="${ls.map(d).join('')}"/>`).join('') + runs.map(([c, n, p]) => `<path class="hit" data-n="${esc(n || 'Unnamed run')}" data-k="${esc(RUN[c] + ' run' + say(0, n))}" d="${p}"/>`).join('');
}
for (const id of ['runs', 'mapruns']) { const el = $(id), off = () => { $('tip').hidden = true; el.querySelector('.hot')?.classList.remove('hot'); };
  el.onpointermove = el.onpointerdown = e => { const t = e.target.closest('.hit'); off(); if (t) { t.classList.add('hot'); Charts.note(e.clientX, e.clientY, t.dataset.n, t.dataset.k); } }; el.onpointerleave = off; }

// ---------- whole-domain map ----------
function map() {
  const V = TERRAIN.map, a = pics.map, z = pics.mapz, cv = $('mapc'); if (!a || !z || !data) return;
  cv.width = V.w; cv.height = V.h; const g = cv.getContext('2d'), im = g.createImageData(V.w, V.h), px = im.data, night = isDark();
  const low = data.sides[0].bands[2], pts = data.sides.map(s => s.bands.map(b => [b.alt, day(b).depth]).reverse()), Z = 60, L = 32, B = 16;
  pts[1].unshift([low.alt, Math.min(day(low).depth, pts[1][0][1])]); // below the higher village, follow the lower one
  // colour table: side blend x altitude x light
  const tab = Array.from({ length: B + 1 }, (_, i) => i / B).map(k => Array.from({ length: Z }, (_, i) => { const alt = V.low + (i + .5) / Z * (V.high - V.low), dep = M.lerp(alt, pts[0]) * k + M.lerp(alt, pts[1]) * (1 - k); return Array.from({ length: L }, (_, j) => ground(j / (L - 1), alt, dep, night)); }));
  for (let r = 0; r < V.h; r++) for (let c = 0; c < V.w; c++) {
    const i = (r * V.w + c) * 4, h = z.px[((r >> 1 < z.h ? r >> 1 : z.h - 1) * z.w + (c >> 1 < z.w ? c >> 1 : z.w - 1)) * 4], u = c / V.w, k = Math.round(M.clamp((u - V.split[0] + .1) / (V.split[1] - V.split[0] + .2), 0, 1) * B);
    const q = tab[k][Math.min(Z - 1, h * Z >> 8)][a.px[i] * L >> 8]; px[i] = q[0]; px[i + 1] = q[1]; px[i + 2] = q[2]; px[i + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  const s = $('mapruns'); s.setAttribute('viewBox', `0 0 ${V.w} ${V.h}`); s.innerHTML = sel.pistes ? overlay(V, x => x * V.w, y => y * V.h) : ''; $('mapkey').hidden = !sel.pistes;
  $('places').innerHTML = V.places.map(([n, x, y, k]) => k < 0 ? `<span class="place" style="left:${x * 100}%;top:${y * 100}%">${n}</span>` : `<button type="button" class="place big" data-side="${k}" aria-pressed="${k === sel.side}" style="left:${(k ? x : x + .06) * 100}%;top:${(k ? y : y - .05) * 100}%">${n} <b>${day(data.sides[k].bands[1]).score}</b></button>`).join('');
  $('places').querySelectorAll('button').forEach(b => b.onclick = () => setSide(+b.dataset.side));
  const d = data.sides.map(x => day(x.bands[1])), gap = d[0].score - d[1].score, w = longDay(sel.day);
  $('maptext').textContent = (Math.abs(gap) < 3 ? `On ${w} both sides score about the same at mid-mountain.` : `On ${w} the ${data.sides[gap > 0 ? 0 : 1].label} side scores better at mid-mountain.`) + (shownLive() && link() && group(link()) !== 'open' ? ` The link over the Col de la Madeleine is ${group(link()) === 'closed' ? 'closed' : 'not open yet'}${link().note ? ' (' + link().note.toLowerCase() + ')' : ''}, so plan to stay on one side.` : ' The two sides link by piste and lift around the Col de la Madeleine.') + ' Snow cover on the map is the estimate for that morning.';
  $('sidecards').innerHTML = data.sides.map((x, i) => `<button type="button" class="card" data-side="${i}" aria-pressed="${i === sel.side}"><strong>${x.label}</strong><span class="n">${d[i].score}</span><span>${S[d[i].am].label}<br>${cm(d[i].fresh72)} new in 3 days, ${cm(d[i].depth)} deep at ${alt(x.bands[1].alt)}</span></button>`).join('');
  $('sidecards').querySelectorAll('button').forEach(b => b.onclick = () => setSide(+b.dataset.side));
}
function words() {
  const b = band(), d = day(), at = alt(b.alt), ds = data.days.map(x => b.by.get(x)), best = ds.reduce((a, x) => x.score > a.score ? x : a, ds[0]);
  const st = liftState(d.date), isToday = d.date === data.today, wd = isToday ? 'Today' : fmt(d.date, { weekday: 'long' });
  $('headline').textContent = st === 'before' ? `Lifts are due to open on ${shortDay(side().season.open)}` : st === 'after' ? 'Outside the published lift season'
    : d.am === d.pm ? `${S[d.am].label} at ${at}` : `${S[d.am].label} early, ${S[d.pm].later} later`;
  const bits = [`${wd} at ${at} on the ${side().label} side scores ${d.score} out of 100, ${M.grade(d.score).toLowerCase()}.`];
  bits.push(d.fresh24 >= 1 ? `${cm(d.fresh24)} of new snow falls in the 24 hours before opening.` : d.rain >= 2 ? `Rain is forecast, about ${Math.round(d.rain)} mm.` : 'No new snow before opening.');
  if (best.score > d.score + 2) bits.push(`Best day ahead: ${fmt(best.date, { weekday: 'long' })}, ${best.score}.`); else bits.push('No better day in the forecast.');
  if (shownLive()) { const s = [0, 1].map(k => count(k, 1)), l = link(); bits.push(`Right now ${s[0].open + s[1].open} of ${s[0].all + s[1].all} lifts are open` + (l && group(l) === 'closed' ? ', and the link between the sides is closed.' : '.')); }
  $('lede').textContent = bits.join(' ');
}

// ---------- controls ----------
$('sides').insertAdjacentHTML('beforeend', C.sides.map((x, i) => `<label><input type="radio" name="side" id="side-${x.id}" value="${i}"><span>${x.label}</span></label>`).join(''));
$('sides').onchange = e => setSide(+e.target.value);
$('alts').insertAdjacentHTML('beforeend', [0, 1, 2].map(i => `<label><input type="radio" name="alt" id="alt-${i}" value="${i}"><span id="altlab-${i}"></span></label>`).join(''));
$('alts').onchange = e => setBand(+e.target.value);
function setSide(i) { sel.side = i; keepPref(); all(); }
function setBand(i) { sel.band = i; keepPref(); all(); }
for (const id of ['pistes', 'pistes2']) $(id).onchange = e => { sel.pistes = e.target.checked; keepPref(); $('pistes').checked = $('pistes2').checked = sel.pistes; if (data) { hero(); map(); liveView(); } };
$('pistes').checked = $('pistes2').checked = sel.pistes;
$('hour').oninput = e => { sel.hour = +e.target.value; hourLabel(); hero(); };
const hourLabel = () => { const t = String(sel.hour).padStart(2, '0') + ':00'; $('hourlab').textContent = t; $('hour').value = sel.hour; $('hour').setAttribute('aria-valuetext', t); };
function dayStrip() {
  const b = band(), keep = $('days').scrollLeft, focus = document.activeElement?.dataset?.date;
  $('days').style.setProperty('--n', data.days.length);
  $('days').innerHTML = data.days.map((x, i) => { const d = b.by.get(x);
    return `<button type="button" class="dayb" data-date="${esc(x)}" aria-pressed="${x === sel.day}"><strong>${x === data.today ? 'Today' : fmt(x, { weekday: 'short' })} ${fmt(x, { day: 'numeric' })}</strong><span class="n">${d.score}</span><span class="m"><i style="width:${d.score}%"></i></span><span>${M.grade(d.score)}</span><span>${d.snow >= 1 ? cm(d.snow) + ' snow' : d.snow >= .1 ? 'Flurries' : d.rain >= 1 ? Math.round(d.rain) + ' mm rain' : 'Dry'}</span><span>${deg(d.tMin)} to ${deg(d.tMax)}</span></button>`; }).join('');
  $('days').scrollLeft = keep;
  $('days').querySelectorAll('button').forEach(el => { el.onclick = () => { sel.day = el.dataset.date; all(); }; if (el.dataset.date === focus) el.focus(); });
}

// ---------- one day ----------
function dayView() {
  const b = band(), d = day(), P = d.parts, gust = Math.round(d.gust);
  $('dayname').textContent = `${longDay(d.date)}, ${side().label}, ${alt(b.alt)}`;
  const far = data.days.indexOf(d.date);
  $('scorebox').innerHTML = `<span class="big">${d.score}</span><p><b>${M.grade(d.score)}</b>out of 100${far > 5 ? '. Six or more days ahead, so expect changes' : ''}</p>`;
  const rows = [
    ['Snow surface', P.surface, d.am === d.pm ? S[d.am].label + ' all day' : `${S[d.am].label}, then ${low(d.pm)}`],
    ['Cover', P.cover, `About ${cm(d.depth)} on the ground, estimated`],
    ['Sky and visibility', P.sky, (d.cloud < 25 ? 'Mostly clear' : d.cloud < 60 ? 'Some cloud' : d.cloud < 85 ? 'Mostly cloudy' : 'Overcast') + (d.hours.some(h => +h.time.slice(11, 13) >= 9 && +h.time.slice(11, 13) <= 16 && h.p >= .2) ? ', with snow or rain in lift hours' : '')],
    ['Wind', P.wind, `Gusts to ${gust} km/h` + (gust >= 80 ? ', lift closures likely' : gust >= 60 ? ', exposed lifts may close' : '')],
  ];
  $('parts').innerHTML = rows.map(([n, v, t]) => `<div class="part"><div><b>${n}</b><span>${v}</span></div><div class="meter"><i style="width:${v}%"></i></div><small>${esc(t)}</small></div>`).join('');

  const h = d.hours, n = h.length, hh = i => h[i].time.slice(11, 16), tick = [0, 3, 6, 9, 12, 15, 18, 21].map(i => [i, String(i).padStart(2, '0') + ':00']);
  const tipOf = i => ({ head: hh(i), rows: [{ v: deg(h[i].t), k: 'air temperature', c: 'var(--s1)' }, { v: h[i].snow.toFixed(1) + ' cm', k: 'snow', c: 'var(--s1)' }, { v: h[i].rain.toFixed(1) + ' mm', k: 'rain', c: 'var(--s2)' }, { v: num(h[i].gust) ? Math.round(h[i].gust) + ' km/h' : 'no data', k: 'gusts' }, { v: S[h[i].surface].label, k: '' }] });
  if (!$('h-t')) $('hourly').innerHTML = '<div id="h-t"></div><div class="key"><span><i></i>Snow</span><span><i class="rain"></i>Rain, 1 mm drawn as 1 cm</span></div><div id="h-p"></div><div id="h-w"></div>';
  const ts = h.map(x => x.t).filter(num), t0 = Math.min(-5, Math.floor(Math.min(...ts) / 5) * 5), t1 = Math.max(5, Math.ceil(Math.max(...ts) / 5) * 5), stepT = t1 - t0 > 15 ? 10 : 5;
  const tks = []; for (let t = Math.ceil(t0 / stepT) * stepT; t <= t1; t += stepT) tks.push(t);
  const lifts = c => `<rect x="${c.L + 9 * c.step}" y="${c.T}" width="${8 * c.step}" height="${c.ph}" fill="var(--ink)" opacity=".05"/>`;
  const line = (k) => c => lifts(c) + `<path d="${c.path(h.map(x => x[k]), c.X, c.Y)}" fill="none" stroke="var(--s1)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  chart($('h-t'), { title: 'Temperature', unit: '°C, lift hours shaded', label: `Hourly temperature from ${deg(d.tMin)} to ${deg(d.tMax)}`, n, h: 130, min: t0, max: t1, ticks: tks, band: 1, draw: line('t'), tip: tipOf, start: 9 });
  const pm = niceMax(Math.max(...h.map(x => x.snow + x.rain)), 2) <= 5 ? Math.max(2, Math.ceil(Math.max(...h.map(x => x.snow + x.rain)))) : niceMax(Math.max(...h.map(x => x.snow + x.rain)), 5);
  chart($('h-p'), { title: 'Snow and rain', unit: 'cm of snow or mm of rain per hour', label: `${cm(d.snow)} of snow and ${Math.round(d.rain)} mm of rain over the day`, n, h: 110, min: 0, max: pm, ticks: [0, pm / 2, pm], band: 1, tip: tipOf, start: 9,
    draw: c => lifts(c) + h.map((x, i) => { const w = Math.min(24, c.step - 2), X = c.X(i) - w / 2, sH = c.base - c.Y(x.snow), rH = c.base - c.Y(x.rain); return c.bar(X, c.base - sH, w, sH, 'var(--s1)') + c.bar(X, c.base - sH - (sH > 1 ? 2 : 0) - rH, w, rH, 'var(--s2)'); }).join('') });
  const gm = Math.max(80, niceMax(d.hours.reduce((a, x) => Math.max(a, x.gust || 0), 0), 80));
  chart($('h-w'), { title: 'Wind gusts', unit: 'km/h', label: `Gusts up to ${gust} km/h in lift hours`, n, h: 150, min: 0, max: gm, ticks: [0, gm / 2, gm], xticks: tick, band: 1, tip: tipOf, start: 9,
    draw: c => `<line x1="${c.L}" x2="${c.W - c.R}" y1="${c.Y(60)}" y2="${c.Y(60)}" stroke="var(--soft)" stroke-width="1.5" stroke-dasharray="6 4"/><text x="${c.W - c.R}" y="${c.Y(60) - 5}" text-anchor="end">Exposed lifts at risk, 60</text>` + line('gust')(c) });
  table($('hourlyT'), ['Hour', 'Temp', 'Snow cm', 'Rain mm', 'Gust km/h', 'Cloud', 'Surface'], h.map((x, i) => [hh(i), deg(x.t), x.snow.toFixed(1), x.rain.toFixed(1), num(x.gust) ? Math.round(x.gust) : '', num(x.cloud) ? Math.round(x.cloud) + '%' : '', S[x.surface].label]));

  const head = ['Altitude', 'Score', 'Morning', 'Afternoon', 'New snow, 24 h', 'New snow, 3 days', 'Depth', 'Temperature', 'Top gust'];
  $('bands').innerHTML = `<thead><tr>${head.map(x => `<th>${x}</th>`).join('')}</tr></thead>` + data.sides.map((sd, k) => `<tbody><tr class="group"><th colspan="${head.length}">${sd.label}</th></tr>` + sd.bands.map((x, i) => { const e = day(x), c = [`<b>${alt(x.alt)}</b> ${x.label}`, e.score, S[e.am].label, S[e.pm].label, cm(e.fresh24), cm(e.fresh72), cm(e.depth), `${deg(e.tMin)} to ${deg(e.tMax)}`, Math.round(e.gust) + ' km/h'];
    return `<tr class="${k === sel.side && i === sel.band ? 'on' : ''}">${c.map((v, j) => `<td data-l="${head[j]}">${v}</td>`).join('')}</tr>`; }).join('') + '</tbody>').join('');
}

// ---------- ten days and model spread ----------
function modelView() {
  const b = band(), ds = data.days, main = ds.map(x => b.by.get(x).snow), mods = ds.map(modelDays), total = main.reduce((a, x) => a + x, 0);
  const n3 = Math.min(3, ds.length), near = main.slice(0, n3).reduce((a, x) => a + x, 0);
  $('snowhead').textContent = total < 1 ? `Hardly any snow ahead at ${alt(b.alt)}` : near < 1 ? `Little snow in the next ${n3} days at ${alt(b.alt)}` : `About ${cm(near)} of snow in the next ${n3} days at ${alt(b.alt)}`;
  const sums = C.models.map((m, j) => mods.slice(0, n3).every(r => r[j] != null) ? mods.slice(0, n3).reduce((a, r) => a + r[j], 0) : null), have = sums.filter(num);
  let say = 'Model comparison is unavailable right now.';
  if (have.length > 1) { const lo = Math.min(...have), hi = Math.max(...have);
    say = hi < 2 ? `All ${have.length} models agree on little or no snow over the next three days.` : hi - lo <= Math.max(5, hi * .35) ? `The models agree well on the next three days: ${Math.round(lo)} to ${Math.round(hi)} cm.` : `The models disagree on the next three days, from ${Math.round(lo)} to ${Math.round(hi)} cm. Treat the total as a rough guide.`; }
  if (ds.length > n3 && total >= 1) say += ` The main forecast reaches ${cm(total)} over ${ds.length} days, but the later days are far less certain.`;
  $('snowsub').textContent = say;
  const mx = niceMax(Math.max(...main, ...mods.flat().filter(num)), 5), peak = main.indexOf(Math.max(...main));
  chart($('models'), { label: `Snowfall per day. ${cm(total)} in total`, unit: '', n: ds.length, h: 260, min: 0, max: mx, ticks: [0, mx / 2, mx], band: 1, xticks: ds.map((x, i) => [i, fmt(x, { weekday: 'short' }) + ' ' + fmt(x, { day: 'numeric' })]),
    draw: c => ds.map((x, i) => { const w = 22, X = c.X(i), v = mods[i].filter(num); let s = c.bar(X - w - 1, c.Y(main[i]), w, c.base - c.Y(main[i]), 'var(--s1)');
      if (v.length && Math.max(...v) >= .5) { const cx = X + 11; s += `<line x1="${cx}" x2="${cx}" y1="${c.Y(Math.min(...v))}" y2="${c.Y(Math.max(...v))}" stroke="var(--soft)" stroke-width="1.5"/>` + v.map(q => `<circle cx="${cx}" cy="${c.Y(q)}" r="4" fill="var(--ink)" stroke="var(--tint)" stroke-width="2"/>`).join(''); }
      if (i === peak && main[i] >= 1) s += `<text class="v" x="${X - w / 2 - 1}" y="${c.Y(main[i]) - 6}" text-anchor="middle">${Math.round(main[i])} cm</text>`; return s; }).join(''),
    tip: i => ({ head: longDay(ds[i]), rows: [{ c: '#6aabf1', v: main[i].toFixed(1) + ' cm', k: 'main forecast' }, ...C.models.map((m, j) => ({ v: num(mods[i][j]) ? mods[i][j].toFixed(1) + ' cm' : 'no data', k: m.label }))] }) });
  const all4 = [['Main forecast', near], ...C.models.map((m, j) => [m.label, sums[j]])], tm = Math.max(1, ...all4.map(x => x[1] || 0));
  $('totals').innerHTML = `<h3>Next ${n3} days, total</h3>` + all4.map(([n, v]) => `<div class="tot"><div><span>${n}</span><b>${num(v) ? cm(v) : 'no data'}</b></div><div class="meter"><i style="width:${num(v) ? v / tm * 100 : 0}%"></i></div></div>`).join('');
  table($('modelsT'), ['Day', 'Main cm', ...C.models.map(m => m.label)], ds.map((x, i) => [longDay(x), main[i].toFixed(1), ...mods[i].map(v => num(v) ? v.toFixed(1) : 'none')]));
}

// ---------- season ----------
const med = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
function seasonView() {
  const b = band(), cur = A.winterOf(data.today), hist = data.raw.history && data.raw.history.daily;
  const W = hist ? M.winters(hist, lapse(C.sides[0].bands[1].alt)) : {}, now = (W[cur] || []).filter(num), past = Object.keys(W).map(Number).filter(w => w < cur && W[w].length >= 150);
  const N = 181, dateAt = i => A.addDays(cur + '-11-01', i), months = [0, 30, 61, 92, 120, 151].map((i, k) => [i, ['1 Nov', '1 Dec', '1 Jan', '1 Feb', '1 Mar', '1 Apr'][k]]);
  const st = Array.from({ length: N }, (_, i) => { const v = past.map(w => W[w][i]).filter(num); return v.length ? { lo: Math.min(...v), hi: Math.max(...v), m: med(v) } : null; });
  const li = now.length - 1;
  if (li >= 0 && st[li]) {
    const pct = Math.round((now[li] / st[li].m - 1) * 100), rank = past.filter(w => W[w][li] > now[li]).length + 1;
    $('seasonhead').textContent = Math.abs(pct) <= 8 ? 'A normal winter for snowfall so far' : pct > 0 ? `${pct}% more snowfall than usual so far` : `${-pct}% less snowfall than usual so far`;
    $('seasonsub').textContent = `${Math.round(now[li])} cm has fallen at ${alt(b.alt)} between 1 November and ${shortDay(dateAt(li))}, against a median of ${Math.round(st[li].m)} cm over the last ${past.length} winters. That ranks ${rank} of ${past.length + 1}. The archive runs a few days behind.`;
  } else { $('seasonhead').textContent = 'This winter so far'; $('seasonsub').textContent = hist ? 'No snowfall record for this winter yet.' : 'The season archive is unavailable right now.'; }
  const top = niceMax(Math.max(10, ...st.filter(Boolean).map(s => s.hi), ...now), 10);
  chart($('cum'), { label: $('seasonsub').textContent, n: N, h: 280, min: 0, max: top, ticks: [0, top / 2, top], xticks: months, start: Math.max(0, li),
    draw: c => { const v = st.map((s, i) => [i, s]).filter(x => x[1]); if (!v.length) return '';
      return `<path d="${v.map(([i, s], k) => (k ? 'L' : 'M') + c.X(i) + ',' + c.Y(s.hi)).join('')}${v.reverse().map(([i, s]) => 'L' + c.X(i) + ',' + c.Y(s.lo)).join('')}Z" fill="var(--s1)" opacity=".16"/><path d="${c.path(st.map(s => s && s.m), c.X, c.Y)}" fill="none" stroke="var(--soft)" stroke-width="1.5" stroke-dasharray="6 4"/>`
        + (li >= 0 ? `<path d="${c.path(now, c.X, c.Y)}" fill="none" stroke="var(--s1)" stroke-width="2.5" stroke-linejoin="round"/><circle cx="${c.X(li)}" cy="${c.Y(now[li])}" r="5" fill="var(--s1)" stroke="var(--bg)" stroke-width="2"/><text class="v" x="${c.X(li)}" y="${c.Y(now[li]) - 12}" text-anchor="${li < 12 ? 'start' : 'middle'}">${Math.round(now[li])} cm</text>` : ''); },
    tip: i => st[i] && { head: shortDay(dateAt(i)), rows: [...(num(now[i]) ? [{ c: '#6aabf1', v: Math.round(now[i]) + ' cm', k: 'this winter' }] : []), { v: Math.round(st[i].m) + ' cm', k: 'median' }, { v: `${Math.round(st[i].lo)} to ${Math.round(st[i].hi)} cm`, k: 'range' }] } });
  table($('cumT'), ['Winter', li >= 0 ? 'By ' + shortDay(dateAt(li)) : 'To date', 'Full season to 30 Apr'], [...(li >= 0 ? [[`${cur}/${String(cur + 1).slice(2)}`, Math.round(now[li]) + ' cm', 'in progress']] : []), ...past.reverse().map(w => [`${w}/${String(w + 1).slice(2)}`, li >= 0 && num(W[w][li]) ? Math.round(W[w][li]) + ' cm' : '', Math.round(W[w].at(-1)) + ' cm'])]);

  const from = cur + '-11-01', ds = b.days.filter(d => d.date >= from && d.depth != null), split = ds.findIndex(d => d.date >= data.today), ys = ds.map(d => d.depth), dm = niceMax(Math.max(...ys, 10), 20);
  const every = Math.max(1, Math.round(ds.length / 6));
  chart($('depth'), { label: `Estimated depth ${cm(b.by.get(data.today)?.depth ?? 0)} today`, n: ds.length, h: 280, min: 0, max: dm, ticks: [0, dm / 2, dm], start: Math.max(0, split), xticks: ds.map((d, i) => [i, shortDay(d.date)]).filter((_, i) => i % every === 0),
    draw: c => { const s = split < 0 ? ds.length - 1 : split, p = 'fill="none" stroke="var(--s1)" stroke-width="2.5" stroke-linejoin="round"'; return `<path d="${c.path(ys.map((v, i) => i <= s ? v : null), c.X, c.Y)}" ${p}/><path d="${c.path(ys.map((v, i) => i >= s ? v : null), c.X, c.Y)}" ${p} opacity=".5"/><circle cx="${c.X(s)}" cy="${c.Y(ys[s])}" r="5" fill="var(--s1)" stroke="var(--bg)" stroke-width="2"/><text class="v" x="${c.X(s)}" y="${c.Y(ys[s]) - 12}" text-anchor="end">${cm(ys[s])}</text>`; },
    tip: i => ({ head: shortDay(ds[i].date) + (ds[i].date > data.today ? ', forecast' : ''), rows: [{ c: '#6aabf1', v: cm(ds[i].depth), k: 'on the ground' }, { v: cm(ds[i].snow), k: 'fell that day' }] }) });
  table($('depthT'), ['Date', ...bandsNow().map(x => alt(x.alt))], ds.filter((d, i) => i % 7 === 0 || i === ds.length - 1).map(d => [shortDay(d.date), ...bandsNow().map(x => cm(x.by.get(d.date).depth))]));
}

function all() {
  if (!data) return;
  if (!data.days.includes(sel.day)) sel.day = data.days[0];
  $('main').hidden = false; $('alt-' + sel.band).checked = true; $('side-' + side().id).checked = true; bandsNow().forEach((b, i) => { $('altlab-' + i).textContent = `${b.label}, ${alt(b.alt)}`; });
  words(); hourLabel(); hero(); dayStrip(); liveView(); dayView(); map(); modelView(); seasonView();
}

// ---------- loading ----------
const NAMES = { season: 'early-season archive', models: 'model comparison', history: 'past winters' };
function show(raw, note) {
  const next = build(raw); data = next;
  const t = new Intl.DateTimeFormat(LOC, { timeZone: C.tz, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(raw.fetchedAt);
  const gaps = (raw.missing || []).map(k => NAMES[k]).filter(Boolean);
  $('status').textContent = `${note} ${t}` + (gaps.length ? `. Missing: ${gaps.join(', ')}` : '');
  all();
}
let busy = false;
async function refresh(force) {
  if (busy) return; busy = true; $('refresh').disabled = true; $('main').classList.toggle('dim', !!data);
  const cached = store.get('vs-raw2'), snap = window.SNAPSHOT, held = [cached, snap].filter(x => x && x.forecast).sort((a, b) => b.fetchedAt - a.fetchedAt)[0];
  if (!data && held) try { show(held, 'Saved forecast from'); } catch {}
  try {
    if (!force && data && Date.now() - data.raw.fetchedAt < 30 * 6e4) { show(data.raw, 'Forecast fetched'); }
    else { const raw = await A.fetchAll(held || (data && data.raw)); show(raw, 'Forecast fetched'); store.set('vs-raw2', raw); }
  } catch (e) {
    if (data) show(data.raw, 'Could not update. Showing forecast from');
    else { $('headline').textContent = 'The forecast could not be loaded'; $('lede').textContent = 'Check your connection, then press Refresh.'; $('status').textContent = e && e.message ? e.message : 'No data'; }
  }
  busy = false; $('refresh').disabled = false; $('main').classList.remove('dim');
}
$('refresh').onclick = () => refresh(true);
sel.hour = M.clamp(+A.nowThere().slice(11, 13), 9, 16);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(false); });
setInterval(() => { if (!document.hidden) refresh(false); }, 10 * 6e4);
let rw = 0; const heroRO = new ResizeObserver(() => { const w = $('view').clientWidth; if (data && w !== rw) { rw = w; hero(); } }); heroRO.observe($('view'));
const themeMO = new MutationObserver(() => data && (hero(), map())); themeMO.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => data && (hero(), map()));
refresh(false);
Live.start(C.live, setLive);
for (const e of ['online', 'offline']) addEventListener(e, () => setLive(live));
}
