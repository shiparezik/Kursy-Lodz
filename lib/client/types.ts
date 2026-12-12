import type { Departure } from '../arrivals.ts';

export type { Departure };

export type TransportType = 'tram' | 'bus';
export type Filter = 'all' | TransportType;

/** [id, numer na słupku, nazwa, lat, lon, maska typów (1 tramwaj, 2 autobus), linie] */
export type StopTuple = [string, string, string, number, number, number, string[]];

export type Stop = {
  id: string;
  code: string;
  name: string;
  lat: number;
  lon: number;
  hasTram: boolean;
  hasBus: boolean;
  lines: string[];
};

export type Route = { id: string; name: string; type: TransportType };

export type Network = {
  version: string;
  stops: Stop[];
  stopsById: Map<string, Stop>;
  stopsByCode: Map<string, Stop>;
  routes: Map<string, Route>;
};

export type LiveVehicle = {
  id: string;
  tripId: string;
  routeId: string;
  line: string;
  type: TransportType;
  headsign: string;
  lat: number;
  lon: number;
  speed: number | null;
  delay: number | null;
  stopId: string | null;
  status: number | null;
  ts: number;
};

export type LiveAlert = { header: string; description: string; routes: string[]; stops: string[] };

export type LiveResponse = { feedTimestamp: number; vehicles: LiveVehicle[]; alerts: LiveAlert[] };

export type StopResponse = {
  stopId: string;
  liveOk: boolean;
  feedTimestamp: number | null;
  scheduleVersion: string;
  departures: Departure[];
};

export type Selection =
  | { kind: 'stop'; id: string }
  | { kind: 'vehicle'; id: string }
  | { kind: 'line'; id: string }
  | null;

export async function loadNetwork(): Promise<Network> {
  const res = await fetch('/data/network.json');
  if (!res.ok) throw new Error('Nie udało się wczytać sieci przystanków');
  const raw = (await res.json()) as { version: string; stops: StopTuple[]; routes: [string, string, TransportType][] };
  const stops = raw.stops.map(([id, code, name, lat, lon, mask, lines]) => ({
    id,
    code,
    name,
    lat,
    lon,
    hasTram: (mask & 1) === 1,
    hasBus: (mask & 2) === 2,
    lines,
  }));
  return {
    version: raw.version,
    stops,
    stopsById: new Map(stops.map((s) => [s.id, s])),
    stopsByCode: new Map(stops.map((s) => [s.code, s])),
    routes: new Map(raw.routes.map(([id, name, type]) => [id, { id, name, type }])),
  };
}

/** Normalizacja do wyszukiwania: bez wielkości liter i polskich znaków. */
export function fold(text: string) {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l');
}

export function distanceMeters(aLat: number, aLon: number, bLat: number, bLon: number) {
  const R = 6371000;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLon = ((bLon - aLon) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function lineColor(type: TransportType, line: string) {
  if (/^N/i.test(line)) return '#1f2a44'; // nocne
  return type === 'tram' ? '#d7263d' : '#1d5fd1';
}

export function delayLabel(delaySeconds: number) {
  const min = Math.round(delaySeconds / 60);
  if (min === 0) return 'o czasie';
  return min > 0 ? `+${min} min` : `${min} min`;
}

export function delayTone(delaySeconds: number | null) {
  if (delaySeconds === null) return 'muted';
  if (delaySeconds >= 300) return 'late';
  if (delaySeconds >= 120) return 'warn';
  if (delaySeconds <= -60) return 'early';
  return 'ok';
}

export function sortLines(a: string, b: string) {
  return a.localeCompare(b, 'pl', { numeric: true });
}
