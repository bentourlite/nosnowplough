// Small SVG chart kit: one plot, one y axis, shared pointer and keyboard tooltip.
(function (root) {
  const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const tip = document.getElementById('tip');
  const bar = (x, y, w, h, fill, o = '') => { // rounded data end, square at the baseline
    if (h <= 0.3) return ''; const r = Math.min(4, w / 2, h);
    return `<path d="M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z" fill="${fill}" ${o}/>`;
  };
  const path = (ys, X, Y) => { let d = '', pen = false; ys.forEach((v, i) => { if (typeof v !== 'number' || !isFinite(v)) { pen = false; return; } d += (pen ? 'L' : 'M') + X(i).toFixed(1) + ',' + Y(v).toFixed(1); pen = true; }); return d; };
  function niceMax(v, min) { const m = Math.max(v, min); for (const s of [5, 10, 20, 30, 40, 60, 80, 100, 150, 200, 300, 400, 600, 800, 1000, 1200, 1500, 2000]) if (m <= s) return s; return Math.ceil(m / 500) * 500; }

  // o: {title, unit, label, n, h, min, max, ticks, xticks:[[i,text]], band, draw(ctx), tip(i)->{head, rows:[{c,v,k}]}}
  const live = new Map();
  function chart(el, o) {
    if (!live.has(el)) {
      const st = {}; live.set(el, st); el.classList.add('chart');
      new ResizeObserver(() => { if (st.w !== el.clientWidth) render(el, st); }).observe(el);
    }
    const st = live.get(el); st.o = o; render(el, st);
  }
  function render(el, st) {
    const o = st.o, W = st.w = el.clientWidth; if (!W) return;
    const L = 40, R = 14, T = 16, B = o.xticks ? 24 : 6, H = o.h, pw = W - L - R, ph = H - T - B;
    const step = o.band ? pw / o.n : pw / Math.max(1, o.n - 1);
    const X = i => L + (o.band ? (i + .5) * step : i * step), Y = v => T + ph * (1 - (v - o.min) / (o.max - o.min));
    let s = o.ticks.map(t => `<line x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--${t === o.min || t === 0 ? 'axis' : 'line'})"/><text x="${L - 8}" y="${Y(t) + 4}" text-anchor="end">${t}</text>`).join('');
    if (o.xticks) { let last = -99; for (const [i, t] of o.xticks) { const w = t.length * 6.6, x = Math.min(W - w / 2, Math.max(L, X(i))); if (x - w / 2 < last + 8) continue; last = x + w / 2; s += `<text x="${x}" y="${H - 4}" text-anchor="middle">${esc(t)}</text>`; } }
    s += o.draw({ X, Y, step, W, H, L, R, T, B, pw, ph, bar, path, base: Y(Math.max(0, o.min)) });
    el.innerHTML = (o.title ? `<h4>${esc(o.title)} <em>${esc(o.unit || '')}</em></h4>` : '') +
      `<svg height="${H}" viewBox="0 0 ${W} ${H}" role="img" tabindex="0" aria-label="${esc(o.label)}">${s}<line class="x" y1="${T}" y2="${H - B}" stroke="var(--ink)" visibility="hidden"/><rect x="0" y="0" width="${W}" height="${H}" fill="transparent"/></svg>`;
    const svg = el.querySelector('svg'), hair = svg.querySelector('.x'); let at = o.start ?? 0;
    const show = (i, cx, cy) => {
      at = Math.max(0, Math.min(o.n - 1, i)); const d = o.tip(at); if (!d) return hide();
      hair.setAttribute('x1', X(at)); hair.setAttribute('x2', X(at)); hair.setAttribute('visibility', 'visible');
      tip.innerHTML = `<b>${esc(d.head)}</b>` + d.rows.map(r => `<div>${r.c ? `<i style="background:${r.c}"></i>` : ''}<b>${esc(r.v)}</b> ${esc(r.k)}</div>`).join('');
      tip.hidden = false; const b = svg.getBoundingClientRect(), t = tip.getBoundingClientRect();
      const px = cx ?? b.left + X(at), py = cy ?? b.top + 20;
      tip.style.left = Math.max(8, Math.min(innerWidth - t.width - 8, px + 14 + t.width > innerWidth ? px - t.width - 14 : px + 14)) + 'px';
      tip.style.top = Math.max(8, Math.min(innerHeight - t.height - 8, py - t.height - 12)) + 'px';
    };
    const hide = () => { tip.hidden = true; hair.setAttribute('visibility', 'hidden'); };
    const move = e => { const x = e.clientX - svg.getBoundingClientRect().left - L; show(o.band ? Math.floor(x / step) : Math.round(x / step), e.clientX, e.clientY); };
    svg.onpointermove = svg.onpointerdown = move; svg.onpointerleave = svg.onblur = hide; svg.onfocus = () => svg.matches(':focus-visible') && show(at);
    svg.onkeydown = e => { const k = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (k) { e.preventDefault(); show(at + k); } else if (e.key === 'Escape') hide(); };
  }
  function table(el, head, rows) {
    el.innerHTML = `<table><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }
  function note(x, y, title, sub) {
    tip.innerHTML = `<b>${esc(title)}</b><div>${esc(sub)}</div>`; tip.hidden = false; const t = tip.getBoundingClientRect();
    tip.style.left = Math.max(8, Math.min(innerWidth - t.width - 8, x + 14)) + 'px'; tip.style.top = Math.max(8, y - t.height - 12) + 'px';
  }
  root.Charts = { note, chart, table, esc, niceMax };
})(window);
