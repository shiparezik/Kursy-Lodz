import 'server-only';
import GtfsRealtimeBindings from 'gtfs-realtime-bindings';
import type { LiveTrip } from './arrivals';

const { FeedMessage } = GtfsRealtimeBindings.transit_realtime;

const BASE = 'https://otwarte.miasto.lodz.pl/wp-content/uploads/2025/06';
const TRIP_UPDATES_URL = `${BASE}/trip_updates.bin`;
const VEHICLES_URL = `${BASE}/vehicle_positions.bin`;
const ALERTS_URL = `${BASE}/alerts.bin`;

/** Źródło odświeża dane co ok. 10 s, więc częstsze pobieranie nic nie daje. */
const CACHE_MS = 8_000;

export type Vehicle = {
  id: string;
  tripId: string;
  routeId: string;
  lat: number;
  lon: number;
  /** km/h */
  speed: number | null;
  /** sekundy, z trip_updates */
  delay: number | null;
  stopId: string | null;
  /** 0 = dojeżdża do przystanku, 1 = stoi na przystanku, 2 = w drodze */
  status: number | null;
  ts: number;
};

export type Alert = { header: string; description: string; routes: string[]; stops: string[] };

export type LiveSnapshot = {
  fetchedAt: number;
  feedTimestamp: number;
  trips: Map<string, LiveTrip>;
  vehicles: Vehicle[];
  alerts: Alert[];
};

let cache: { at: number; promise: Promise<LiveSnapshot> } | null = null;

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

async function decode(url: string) {
  const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(6_000) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return FeedMessage.decode(new Uint8Array(await res.arrayBuffer()));
}

function text(t: { translation?: { text?: string | null; language?: string | null }[] | null } | null | undefined) {
  const list = t?.translation ?? [];
  return (list.find((x) => x.language === 'pl') ?? list[0])?.text ?? '';
}

async function load(): Promise<LiveSnapshot> {
  const [updates, positions, alertsFeed] = await Promise.all([
    decode(TRIP_UPDATES_URL),
    decode(VEHICLES_URL),
    decode(ALERTS_URL).catch(() => null), // komunikaty są dodatkiem, ich brak nie blokuje reszty
  ]);

  const trips = new Map<string, LiveTrip>();
  for (const e of updates.entity) {
    const tu = e.tripUpdate;
    const tripId = tu?.trip?.tripId;
    if (!tu || !tripId) continue;
    // Bierzemy pierwszą prognozę w kursie: to przystanek, do którego pojazd jedzie.
    const stu = tu.stopTimeUpdate?.find((s) => s.arrival?.delay != null || s.departure?.delay != null);
    if (!stu) continue;
    trips.set(tripId, {
      delay: Number(stu.arrival?.delay ?? stu.departure?.delay ?? 0),
      seq: Number(stu.stopSequence ?? 0),
      ts: Number(tu.timestamp ?? updates.header.timestamp),
      vehicleId: tu.vehicle?.id ?? undefined,
    });
  }

  const vehicles: Vehicle[] = [];
  for (const e of positions.entity) {
    const v = e.vehicle;
    const pos = v?.position;
    const tripId = v?.trip?.tripId;
    if (!v || !pos || !tripId) continue;
    const speed = num(pos.speed);
    vehicles.push({
      id: v.vehicle?.id ?? e.id,
      tripId,
      routeId: v.trip?.routeId ?? '',
      lat: pos.latitude,
      lon: pos.longitude,
      speed: speed === null ? null : Math.round(speed * 3.6),
      delay: trips.get(tripId)?.delay ?? null,
      stopId: v.stopId ?? null,
      status: num(v.currentStatus),
      ts: Number(v.timestamp ?? positions.header.timestamp),
    });
  }

  const alerts: Alert[] = (alertsFeed?.entity ?? [])
    .filter((e) => e.alert)
    .map((e) => ({
      header: text(e.alert!.headerText),
      description: text(e.alert!.descriptionText),
      routes: (e.alert!.informedEntity ?? []).map((x) => x.routeId).filter((x): x is string => !!x),
      stops: (e.alert!.informedEntity ?? []).map((x) => x.stopId).filter((x): x is string => !!x),
    }))
    .filter((a) => a.header || a.description);

  return {
    fetchedAt: Date.now(),
    feedTimestamp: Number(positions.header.timestamp),
    trips,
    vehicles,
    alerts,
  };
}

/** Wspólna, krótko buforowana migawka danych na żywo dla wszystkich zapytań. */
export function getLiveSnapshot(): Promise<LiveSnapshot> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.promise;
  const promise = load();
  cache = { at: Date.now(), promise };
  // nieudane pobranie nie może zablokować bufora na 8 s
  promise.catch(() => {
    if (cache?.promise === promise) cache = null;
  });
  return promise;
}
