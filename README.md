# nosnowplough

**Live page: https://bentourlite.github.io/nosnowplough/**

Snow forecast and ski conditions for the Grand Domaine: Valmorel and Saint-François-Longchamp.
Plain HTML, CSS and JavaScript. No build step, no accounts, no API keys.

## Run it

- Open `index.html` in a browser, or run `npm start` and go to http://localhost:8080.
- To put it online, upload `index.html`, `style.css`, `js/` and `data/` to any static host.
- This repository is served by GitHub Pages from the root of `main`, so every push updates the live page.

The page fetches live data from [Open-Meteo](https://open-meteo.com/) in the visitor's browser, reuses it for 30 minutes,
and falls back to `data/snapshot.js` when Open-Meteo cannot be reached. Open-Meteo's free service is for non-commercial use.

## Live lift and piste status

Status, measured snow depth and the avalanche level come from the resort operator's Digisnow widgets (`valmorel.digisnow.app`),
which run hidden in the visitor's browser. They cover Valmorel and Saint-François-Longchamp and update by themselves. No server is needed.
The widgets belong to Domaine Skiable de Valmorel and Digisnow: **use them only with their permission.** Widget ids are in `js/config.js` (`live`).

## Files

| Path | What it does |
|---|---|
| `js/config.js` | Sides, altitudes, lift dates, weather models. **Update the lift dates each season.** |
| `js/api.js` | Fetches the forecast, this season's archive, four weather models and ten past winters |
| `js/model.js` | Snow or rain, snowpack, surface type, ski score |
| `js/live.js` | Reads live status and matches resort names to the map |
| `js/app.js`, `js/charts.js` | The page and its charts |
| `js/terrain.js` | Mountain pictures, domain map, pistes and lifts (generated) |
| `tools/snapshot.mjs` | `npm run snapshot`: refresh the saved data from the API |
| `tools/snapshot-aws.py` | The same from Open-Meteo's public files on AWS |
| `tools/build-terrain.py` | Rebuild `js/terrain.js` when pistes change |

`npm test` checks the snow model, the saved data and the name matching.

## Limits

- Depth and surface type are modelled, not measured, and ignore snowmaking, grooming and drifting.
- The score weights are a judgement, set in `js/model.js` (`WEIGHTS`).
- Status covers what the resort lists. Runs and lifts with no match are drawn faint and marked "No status report".
- `js/live.js` reads the text and icons of the resort's widgets, so a redesign of those widgets can break it. The page then says that status cannot load.

## Credits

Weather: Open-Meteo (CC BY 4.0), using Météo-France, ECMWF, DWD, NOAA and Copernicus ERA5. Pistes and lifts: © OpenStreetMap
contributors (ODbL), via Overture Maps. Terrain: Terrarium tiles, AWS Open Data.
