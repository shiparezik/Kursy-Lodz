// MapLibre 6 ładuje web worker z pliku obok modułu. Po zbundlowaniu ta ścieżka nie istnieje,
// więc kopiujemy worker do public/ i wskazujemy go przez setWorkerUrl().
import { copyFile, mkdir, readFile } from 'node:fs/promises';

const src = new URL('../node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs', import.meta.url);
const { version } = JSON.parse(await readFile(new URL('../node_modules/maplibre-gl/package.json', import.meta.url), 'utf8'));
await mkdir(new URL('../public/vendor/', import.meta.url), { recursive: true });
await copyFile(src, new URL(`../public/vendor/maplibre-gl-worker-${version}.mjs`, import.meta.url));
console.log(`MapLibre worker ${version} -> public/vendor`);
