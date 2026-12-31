// Everything specific to the resort lives here.
(function (root) {
  root.CONFIG = {
    tz: 'Europe/Paris',
    // The Grand Domaine has two sides. Each side has one weather point, read at three altitudes, highest first.
    // x and the pictures come from js/terrain.js (view = key there).
    sides: [
      { id: 'valmorel', label: 'Valmorel', view: 'valmorel', looking: 'south', lat: 45.440, lon: 6.443,
        season: { open: '2026-12-18', close: '2027-04-10' }, // valmorel.com. Update each year.
        bands: [{ id: 'top', label: 'Upper slopes', alt: 2400 }, { id: 'mid', label: 'Mid-mountain', alt: 1900 }, { id: 'village', label: 'Village', alt: 1400 }] },
      { id: 'longchamp', label: 'Saint-François-Longchamp', view: 'longchamp', looking: 'north-east', lat: 45.4185, lon: 6.3805,
        season: { open: '2026-12-18', close: '2027-04-09' }, // Grand Domaine dates, valmorel.com
        bands: [{ id: 'top', label: 'Upper slopes', alt: 2500 }, { id: 'mid', label: 'Mid-mountain', alt: 1900 }, { id: 'village', label: 'Village', alt: 1650 }] },
    ],
    // The resort's own Digisnow widgets, by the ids used on its page. Needs the resort's permission.
    live: { station: 'valmorel', list: 1, links: 7, map: 1, snow: 3, avalanche: 2, page: 'https://skipass.valmorel.com/fr/plan-des-pistes' },
    forecastDays: 10,
    models: [
      { id: 'meteofrance_seamless', label: 'Météo-France' },
      { id: 'ecmwf_ifs025', label: 'ECMWF (Europe)' },
      { id: 'icon_seamless', label: 'DWD ICON (Germany)' },
      { id: 'gfs_seamless', label: 'NOAA GFS (US)' },
    ],
  };
})(typeof window === 'undefined' ? globalThis : window);
