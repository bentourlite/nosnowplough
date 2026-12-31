// Live lift and piste status. The resort's own Digisnow widgets run hidden in the page, and this file reads what they show.
// Anything that cannot be read or matched is reported as unknown, never as open.
(function (root) {
  const norm = x => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/free ride/g, 'freeride').replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(le|la|les|l|de|du|des|d|tsd|tsf|tk|tc|ts|tapis)\b/g, ' ').trim().replace(/\s+/g, ' ');
  const STATE = { open: ['open', 'Open'], opening: ['wait', 'Opening'], 'should open': ['wait', 'Expected to open'], 'momentary stop': ['wait', 'Paused'], closed: ['closed', 'Closed'] };
  const TYPE = { TC: 'gondola', TSD: 'chairlift', TSF: 'chairlift', TS: 'chairlift', TK: 'drag lift', TAPIS: 'moving carpet', TELEBOURG: 'gondola', TELECORDE: 'rope tow' };
  // Saint-François-Longchamp appears only on the resort's map widget, by id: [is a lift, name, lift type]
  const FAR = { 7433: [1, 'Rocher Blanc', 'TK'], 7430: [1, 'Soleil Rouge', 'TS'], 7429: [1, 'Mollaret', 'TS'], 7428: [1, 'Lune Bleue', 'TSD'], 7427: [1, 'Frêne', 'TSD'], 7432: [1, 'Cote 2305', 'TK'],
    'TS-DE-LA-LAUZIERE': [1, 'Lauzière', 'TS'], 'TK-SCHUSS': [1, 'Schuss', 'TK'], 'TK-SAPIN': [1, 'Sapin', 'TK'], 'TSD-MARQUIS': [1, 'Marquis', 'TSD'], 'TS-DES-CLOCHETTES': [1, 'Clochettes', 'TS'],
    7413: [0, 'Combe de Bal'], 7414: [0, 'La Bartavelle'], 7415: [0, 'La Longchamp'], 7416: [0, 'La Platière'], 7417: [0, 'Le Col'], 7418: [0, 'Le Frêne'], 7419: [0, 'Le Lac Blanc'], 7420: [0, 'Le Mollaret'],
    7422: [0, 'Shogun'], 7423: [0, 'Le Dôme'], 7424: [0, 'Le Mur'], 7425: [0, 'Le Renard'], 7426: [0, 'Le Samouraï'], 'Route-du-Tour': [0, 'Route du Tour'], Colombe: [0, 'La Colombe'], Reverdy: [0, 'Reverdy'],
    'La-Lauziere': [0, 'La Lauzière'], Perelle: [0, 'La Perelle'], 'Les-Creches': [0, 'Les Crèches'], "L'Emeraude": [0, 'L’Émeraude'], 'Le-Loup': [0, 'Le Loup'], 'Le-Marquis': [0, 'Le Marquis'], 'La-Cornue': [0, 'La Cornue'],
    "L'Aigle": [0, 'L’Aigle'], 'Le-Sapin': [0, 'Le Sapin'], Rimollard: [0, 'Le Rimolard'], 'Les-Coqs': [0, 'Les Coqs'], 'Chemin-des-Inversaires': [0, 'Chemin des Inversaires'] };
  // resort name -> name on the OpenStreetMap piste map, where spelling alone does not match
  const ALIAS = { 'R:prariond': 'combe prariond', 'R:malatrai a': 'malatrai i', 'R:malatrai b': 'malatrai ii', 'R:fully': 'fuly', 'R:rocher': 'lerocher', 'R:liaison rocher cote soleil': 'rocher cote soleil' };
  const NOTE = [[/vent violent/gi, 'violent wind'], [/vent fort/gi, 'strong wind'], [/manque (de )?neige/gi, 'not enough snow'], [/pas de pi[ée]tons/gi, 'no pedestrians'], [/ferm[ée]e? pour la journ[ée]e/gi, 'closed for the day'], [/faible visibilit[ée]/gi, 'poor visibility'], [/risque (d.)?avalanche/gi, 'avalanche risk']];
  const note = s => { let t = (s || '').trim().replace(/\s+/g, ' '); const raw = t; for (const [a, b] of NOTE) t = t.replace(a, b); if (t === raw && t === t.toUpperCase()) t = t.toLowerCase(); return t && t[0].toUpperCase() + t.slice(1); };
  const title = s => s.toLowerCase().replace(/(^|[\s'’.-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()).replace(/ (De|Du|Des|La|Le|Les|A)(?= )/g, x => x.toLowerCase());
  const key = (lift, name) => { const k = (lift ? 'L:' : 'R:') + norm(name); return ALIAS[k] ? k.slice(0, 2) + ALIAS[k] : k; };
  // "12/31/2026 12:32 PM", in the visitor's own time zone
  const stamp = s => { const m = /(\d+)\/(\d+)\/(\d{4})(?:\s+(\d+):(\d+)\s*([AP])M)?/.exec(s || ''); return m ? new Date(+m[3], m[1] - 1, +m[2], (m[4] % 12 || 0) + (m[6] === 'P' ? 12 : 0), +(m[5] || 0)) : null; };
  const cmOf = s => { const m = /(\d+)\s*cm/.exec(s || ''); return m ? +m[1] : null; };

  function listItem(id, text, cat, state, hours, why) { // one line of the resort's list
    const pre = text.split(' ')[0].toUpperCase(), lift = cat === 'lifts';
    return { id, side: 0, cat, lift, name: title(lift && TYPE[pre] && text.includes(' ') ? text.slice(pre.length + 1).replace(/^(de la|du|des|de) /i, '') : text), type: lift ? TYPE[pre] || 'lift' : '', key: key(lift, text), state, hours: (hours || '').trim().replace(/\s+/g, ' ').replace('-', ' to '), note: note(why) };
  }
  const farItem = (id, state) => { const f = FAR[id]; return f && { id, side: 1, cat: f[0] ? 'lifts' : 'slopes', lift: !!f[0], name: f[1], type: f[0] ? TYPE[f[2]] : '', key: key(f[0], f[1]), state, hours: '', note: '' }; };

  let box, cfg = null, timer, failed = false;
  const el = k => box && box.querySelector(`[data-w=${k}]`)?.shadowRoot, tx = (n, q) => n.querySelector(q)?.textContent.trim() || '';
  const shape = n => [...n.querySelectorAll('svg path, svg polygon, svg circle')].map(e => e.getAttribute('d') || e.getAttribute('points') || e.getAttribute('cx')).join('|');

  function read() {
    const list = el('list'), links = el('links'), map = el('map'); if (!list || !list.querySelector('.assetLine')) return null;
    const icons = {}; for (const i of list.querySelectorAll('.openingStatusLegendItem')) icons[shape(i.querySelector('.openingStatusLegendIcon'))] = tx(i, '.min-w-input').toLowerCase();
    delete icons['']; const state = n => STATE[icons[shape(n)]] ? icons[shape(n)] : null;
    const lines = r => [...r.querySelectorAll('.assetLine')].map(l => listItem(/assetLine (\S+)/.exec(l.className)[1], tx(l, '.assetName'), /category_(\w+)/.exec(l.closest('.assets')?.className)?.[1] || '', state(l.querySelector('.status') || l), tx(l, '.openingHours'), tx(l, '[class*=publicComments]')));
    const items = lines(list), out = { updated: stamp(tx(list, '.lastUpdated')), items, links: links ? lines(links) : [], snow: [], avalanche: null };
    if (map && cfg) { const { width: w, height: h } = cfg.img.versions.original, at = {}, seen = new Set();
      for (const a of cfg.data) for (const id of a.assetIds) if (FAR[id]) at[(a.x / w * 100).toFixed(2) + ',' + (a.y / h * 100).toFixed(2)] = id;
      for (const b of map.querySelectorAll('button.assetBtn')) { const id = at[parseFloat(b.style.left).toFixed(2) + ',' + parseFloat(b.style.top).toFixed(2)]; if (id && !seen.has(id)) { seen.add(id); items.push(farItem(id, state(b))); } } }
    const sn = el('snow'); if (sn) for (const i of [0, 1]) { const z = parseInt(tx(sn, '.zone_' + i)), depth = cmOf(tx(sn, '.cumul_' + i)); if (z && depth != null) out.snow.push({ alt: z, depth, fresh: cmOf(tx(sn, '.fresh_' + i)), on: stamp(tx(sn, '.lastFall_' + i)) }); }
    out.snowDay = sn ? stamp(tx(sn, '.todayIs')) : null;
    const av = el('av'), m = av && /([1-5])\s*\/\s*5\s*(\w[\w ]*)?/.exec(tx(av, '.level-text')); if (m) out.avalanche = { level: +m[1], word: (m[2] || '').trim().toLowerCase() };
    return out;
  }

  function start(c, cb) { // cb(null) while loading, cb(false) when unavailable, cb(reading) on every change
    const host = `https://${c.station}.digisnow.app/`, W = { list: ['ski-area', c.list], links: ['ski-area', c.links], map: ['map', c.map], snow: ['snow', c.snow], av: ['avalanche', c.avalanche] };
    const fail = () => { if (!read()) { failed = true; cb(false); } };
    box = document.createElement('div'); box.hidden = true; box.setAttribute('aria-hidden', 'true');
    box.innerHTML = Object.entries(W).map(([k, [n, id]]) => `<widget-digisnow-${n} data-w="${k}" id="${+id}" station="${c.station}" lang="en"></widget-digisnow-${n}>`).join('');
    document.body.append(box); cb(null);
    let last = ''; const ping = () => { clearTimeout(timer); timer = setTimeout(() => { let r = null; try { r = read(); } catch (e) { console.warn('Live status could not be read', e); } if (!r) return; const s = JSON.stringify(r); if (s !== last) { last = s; cb(r); } }, 250); };
    for (const [k, [n]] of Object.entries(W)) customElements.whenDefined('widget-digisnow-' + n).then(() => { const r = el(k); if (!r) return;
      // the map picture is 3.5 MB and never shown here, so stop it loading
      const drop = () => k === 'map' && r.querySelectorAll('img[src]').forEach(i => i.removeAttribute('src')); drop();
      new MutationObserver(() => { drop(); ping(); }).observe(r, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['d', 'class', 'style'] }); });
    fetch(`${host}v1/widget/config/widgetMap/${+c.map}/${encodeURIComponent(location.href.split(/[?#]/)[0])}`).then(r => r.ok ? r.json() : null).then(j => { cfg = j; ping(); }).catch(() => {});
    const s = document.createElement('script'); s.src = host + 'widget/widget-digisnow-main.js'; s.setAttribute('station', c.station); s.onerror = fail; document.head.append(s);
    setTimeout(fail, 20000);
  }
  root.Live = { start, STATE, norm, key, stamp, note, listItem, farItem, FAR };
})(typeof window === 'undefined' ? globalThis : window);
