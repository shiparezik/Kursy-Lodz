// Przed `npm run dev`: generuje dane z GTFS tylko wtedy, gdy jeszcze ich nie ma.
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

if (!existsSync(new URL('../data/meta.json', import.meta.url))) {
  const r = spawnSync(process.execPath, ['scripts/build-gtfs.mjs'], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}
