import 'server-only';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Meta, ScheduleRow } from './arrivals';

// Dane przygotowane przez scripts/build-gtfs.mjs podczas budowania.
const DATA_DIR = path.join(process.cwd(), 'data');

export type ServerMeta = Meta & { version: string; validFrom: string; validTo: string; generatedAt: string };

let metaPromise: Promise<ServerMeta> | null = null;
const stopCache = new Map<string, ScheduleRow[]>();
const STOP_CACHE_LIMIT = 400;

export function getMeta(): Promise<ServerMeta> {
  metaPromise ??= readFile(path.join(DATA_DIR, 'meta.json'), 'utf8').then((t) => JSON.parse(t) as ServerMeta);
  return metaPromise;
}

const SAFE_ID = /^[\w-]{1,20}$/;

/** Odjazdy z przystanku wg rozkładu albo null, gdy przystanku nie ma. */
export async function getStopSchedule(stopId: string): Promise<ScheduleRow[] | null> {
  if (!SAFE_ID.test(stopId)) return null;
  const cached = stopCache.get(stopId);
  if (cached) return cached;
  try {
    const rows = JSON.parse(await readFile(path.join(DATA_DIR, 'stops', `${stopId}.json`), 'utf8')) as ScheduleRow[];
    if (stopCache.size >= STOP_CACHE_LIMIT) stopCache.delete(stopCache.keys().next().value!);
    stopCache.set(stopId, rows);
    return rows;
  } catch {
    return null;
  }
}
