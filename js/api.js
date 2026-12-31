// Fetches open weather data from Open-Meteo (no key needed) and shapes it for the model.
(function (root) {
  const FORECAST = 'https://api.open-meteo.com/v1/forecast', ARCHIVE = 'https://archive-api.open-meteo.com/v1/archive';
  const PAST = 14, C = root.CONFIG;
  const HOURLY = ['temperature_2m', 'relative_humidity_2m', 'precipitation', 'cloud_cover', 'visibility',
    'wind_speed_10m', 'wind_gusts_10m', 'wind_direction_10m', 'freezing_level_height', 'shortwave_radiation'];
  const ARCH = ['temperature_2m', 'relative_humidity_2m', 'precipitation', 'cloud_cover', 'wind_gusts_10m', 'shortwave_radiation'];
  const KEY = { temperature_2m: 't', relative_humidity_2m: 'rh', precipitation: 'p', cloud_cover: 'cloud', visibility: 'vis',
    wind_speed_10m: 'wind', wind_gusts_10m: 'gust', wind_direction_10m: 'dir', freezing_level_height: 'fl', shortwave_radiation: 'sw' };

  const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00Z') + n * 864e5).toISOString().slice(0, 10);
  // Wall-clock time at the resort, wherever the reader is.
  function nowThere(ms = Date.now()) {
    return new Intl.DateTimeFormat('sv-SE', { timeZone: C.tz, dateStyle: 'short', timeStyle: 'short' }).format(ms).replace(' ', 'T');
  }
  const winterOf = iso => { const y = +iso.slice(0, 4); return +iso.slice(5, 7) >= 9 ? y : y - 1; };

  async function get(url, params) {
    const u = url + '?' + Object.entries(params).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 25000);
    try {
      const r = await fetch(u, { signal: ctl.signal });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j) throw new Error((j && j.reason) || 'HTTP ' + r.status);
      return j;
    } finally { clearTimeout(timer); }
  }

  // prev: an earlier result. Its archive parts are reused on the same day, as they only change daily.
  async function fetchAll(prev) {
    const at = Date.now(), today = nowThere(at).slice(0, 10), w = winterOf(today), pts = C.sides.flatMap(s => s.bands.map(b => ({ lat: s.lat, lon: s.lon, alt: b.alt })));
    const at3 = p => ({ latitude: p.map(x => x.lat).join(), longitude: p.map(x => x.lon).join(), elevation: p.map(x => x.alt).join(), timezone: C.tz });
    const place = at3(pts), mids = C.sides.map(s => ({ lat: s.lat, lon: s.lon, alt: s.bands[1].alt }));
    const same = prev && nowThere(prev.fetchedAt).slice(0, 10) === today, keep = k => same && prev[k] ? Promise.resolve(prev[k]) : null;
    const seasonStart = w + '-10-15', joinDay = addDays(today, -PAST);
    const want = {
      forecast: get(FORECAST, { ...place, hourly: HOURLY.join(), past_days: PAST, forecast_days: C.forecastDays + 1 }),
      season: keep('season') || (joinDay > seasonStart
        ? get(ARCHIVE, { ...place, hourly: ARCH.join(), start_date: seasonStart, end_date: addDays(joinDay, -1) }) : Promise.resolve(null)),
      models: get(FORECAST, { ...at3(mids), hourly: 'temperature_2m,relative_humidity_2m,precipitation', models: C.models.map(m => m.id).join(), forecast_days: C.forecastDays }),
      // past winters: one point for the whole domain, both sides share an archive grid cell
      history: keep('history') || get(ARCHIVE, { ...at3(mids.slice(0, 1)), daily: 'temperature_2m_mean,precipitation_sum', start_date: (w - 10) + '-11-01', end_date: addDays(today, -1) }),
    };
    const out = { fetchedAt: at, missing: [] }, names = Object.keys(want);
    const done = await Promise.allSettled(Object.values(want));
    done.forEach((r, i) => { if (r.status === 'fulfilled') out[names[i]] = r.value; else { out.missing.push(names[i]); out[names[i]] = null; if (names[i] === 'forecast') out.error = r.reason; } });
    if (!out.forecast) throw out.error || new Error('No forecast');
    return out;
  }

  // Raw responses -> one hourly series per altitude band: archive up to two weeks ago, then forecast model.
  function bandRows(raw, i) {
    const pick = src => {
      if (!src) return [];
      const h = (Array.isArray(src) ? src[i] : src).hourly;
      return h.time.map((time, n) => { const o = { time }; for (const k in KEY) if (h[k]) o[KEY[k]] = h[k][n]; return o; });
    };
    const f = pick(raw.forecast), first = f[0].time;
    return pick(raw.season).filter(r => r.time < first).concat(f);
  }

  root.WeatherAPI = { fetchAll, bandRows, nowThere, addDays, winterOf };
})(typeof window === 'undefined' ? globalThis : window);
