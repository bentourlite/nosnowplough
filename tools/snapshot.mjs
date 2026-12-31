// Saves the current weather data to data/snapshot.js, used when the page cannot reach Open-Meteo.
import { writeFile } from 'node:fs/promises';
import '../js/config.js'; import '../js/model.js'; import '../js/api.js';
const raw = await globalThis.WeatherAPI.fetchAll();
if (raw.missing.length) { console.error('Incomplete, not saved. Missing:', raw.missing.join(', ')); process.exit(1); }
await writeFile(new URL('../data/snapshot.js', import.meta.url), '// Saved copy of the weather data from Open-Meteo (CC BY 4.0), shown when it cannot be reached. Rebuild with: npm run snapshot\nwindow.SNAPSHOT=' + JSON.stringify(raw) + ';\n');
console.log('Saved', new Date(raw.fetchedAt).toISOString());
