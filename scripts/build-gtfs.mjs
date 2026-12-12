// Przygotowuje dane z GTFS ZDiT Łódź do szybkiego odczytu w aplikacji.
//
// Użycie:
//   node scripts/build-gtfs.mjs                 -> pobiera aktualny GTFS.zip z otwarte.miasto.lodz.pl
//   node scripts/build-gtfs.mjs ./GTFS.zip      -> używa lokalnego pliku
//
// Wynik:
//   data/meta.json          linie, kursy, kalendarz (tylko serwer)
//   data/stops/<id>.json    odjazdy z przystanku: [kurs, sekundy od północy, numer kolejny]
//   public/data/network.json  przystanki i linie dla mapy
//   public/data/shapes/<linia>.json  przebieg linii (uproszczony)

import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';

const GTFS_URL = 'https://otwarte.miasto.lodz.pl/wp-content/uploads/2025/06/GTFS.zip';
const ROOT = path.resolve(import.meta.dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const PUBLIC_DIR = path.join(ROOT, 'public', 'data');

// --- CSV -------------------------------------------------------------------

/** Dzieli jedną linię CSV, obsługuje pola w cudzysłowie. */
export function splitCsvLine(line) {
  const out = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { out.push(field); field = ''; }
    else field += ch;
  }
  out.push(field);
  return out;
}

/** Iteruje po wierszach pliku GTFS jako obiektach { kolumna: wartość }. */
function* rows(text) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  const header = splitCsvLine(lines[0]).map((h) => h.trim());
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i]) continue;
    const cols = splitCsvLine(lines[i]);
    const row = {};
    for (let c = 0; c < header.length; c++) row[header[c]] = cols[c] ?? '';
    yield row;
  }
}

/** "25:14:00" -> 90840. Godziny po północy są w GTFS większe niż 24. */
export function gtfsTimeToSeconds(value) {
  const [h, m, s] = value.split(':').map(Number);
  return h * 3600 + m * 60 + (s || 0);
}

// --- Upraszczanie przebiegu (Douglas-Peucker) -------------------------------

function perpendicularDistance(p, a, b) {
  // przybliżenie płaskie w metrach, wystarczające dla jednego miasta
  const kx = 111320 * Math.cos((p[1] * Math.PI) / 180);
  const ky = 110540;
  const [px, py] = [p[0] * kx, p[1] * ky];
  const [ax, ay] = [a[0] * kx, a[1] * ky];
  const [bx, by] = [b[0] * kx, b[1] * ky];
  const dx = bx - ax;
  const dy = by - ay;
  if (dx === 0 && dy === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function simplify(points, toleranceMeters) {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [start, end] = stack.pop();
    let maxDist = 0;
    let index = -1;
    for (let i = start + 1; i < end; i++) {
      const d = perpendicularDistance(points[i], points[start], points[end]);
      if (d > maxDist) { maxDist = d; index = i; }
    }
    if (maxDist > toleranceMeters && index !== -1) {
      keep[index] = 1;
      stack.push([start, index], [index, end]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

const round5 = (n) => Math.round(n * 1e5) / 1e5;

// --- Główna część ------------------------------------------------------------

async function loadZip(source) {
  if (source) {
    console.log(`GTFS: plik lokalny ${source}`);
    return new Uint8Array(await readFile(source));
  }
  console.log(`GTFS: pobieranie ${GTFS_URL}`);
  const res = await fetch(GTFS_URL);
  if (!res.ok) throw new Error(`Nie udało się pobrać GTFS: HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

async function main() {
  const started = Date.now();
  const files = unzipSync(await loadZip(process.argv[2]));
  const read = (name) => {
    const file = files[name];
    if (!file) throw new Error(`Brak pliku ${name} w GTFS`);
    return strFromU8(file);
  };

  const feedInfo = [...rows(read('feed_info.txt'))][0] ?? {};

  // Linie: route_type 0 = tramwaj, 3 = autobus
  const routes = {};
  for (const r of rows(read('routes.txt'))) {
    routes[r.route_id] = { n: r.route_short_name || r.route_id, t: r.route_type === '0' ? 'tram' : 'bus' };
  }

  // Kalendarz: w tym GTFS dni kursowania są w calendar_dates (calendar ma same zera),
  // ale obsługujemy oba pliki, żeby skrypt przetrwał zmianę formatu.
  const serviceIds = [];
  const serviceIndex = new Map();
  const svc = (id) => {
    if (!serviceIndex.has(id)) { serviceIndex.set(id, serviceIds.length); serviceIds.push(id); }
    return serviceIndex.get(id);
  };
  const calendar = {};
  const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  for (const c of rows(read('calendar.txt'))) {
    const start = c.start_date;
    const end = c.end_date;
    const d = new Date(Date.UTC(+start.slice(0, 4), +start.slice(4, 6) - 1, +start.slice(6, 8)));
    for (; ; d.setUTCDate(d.getUTCDate() + 1)) {
      const key = d.toISOString().slice(0, 10).replaceAll('-', '');
      if (key > end) break;
      if (c[weekdays[d.getUTCDay()]] === '1') (calendar[key] ??= new Set()).add(svc(c.service_id));
    }
  }
  if (files['calendar_dates.txt']) {
    for (const c of rows(read('calendar_dates.txt'))) {
      const set = (calendar[c.date] ??= new Set());
      if (c.exception_type === '1') set.add(svc(c.service_id));
      else set.delete(svc(c.service_id));
    }
  }

  // Kursy
  const headsigns = [];
  const headsignIndex = new Map();
  const trips = {};
  const shapeUse = new Map(); // route|dir -> Map(shapeId -> liczba kursów)
  for (const t of rows(read('trips.txt'))) {
    const h = t.trip_headsign.trim();
    if (!headsignIndex.has(h)) { headsignIndex.set(h, headsigns.length); headsigns.push(h); }
    trips[t.trip_id] = [t.route_id, headsignIndex.get(h), svc(t.service_id), Number(t.direction_id || 0)];
    const key = `${t.route_id}|${t.direction_id || 0}`;
    if (!shapeUse.has(key)) shapeUse.set(key, new Map());
    const m = shapeUse.get(key);
    m.set(t.shape_id, (m.get(t.shape_id) ?? 0) + 1);
  }

  // Odjazdy pogrupowane po przystankach
  const byStop = new Map();
  const stopRoutes = new Map();
  const lastSeq = new Map(); // kurs -> numer ostatniego przystanku
  for (const st of rows(read('stop_times.txt'))) {
    const trip = trips[st.trip_id];
    if (!trip) continue;
    const time = st.departure_time || st.arrival_time;
    if (!time) continue;
    if (!byStop.has(st.stop_id)) byStop.set(st.stop_id, []);
    const seq = Number(st.stop_sequence);
    byStop.get(st.stop_id).push([st.trip_id, gtfsTimeToSeconds(time), seq]);
    if (seq > (lastSeq.get(st.trip_id) ?? -1)) lastSeq.set(st.trip_id, seq);
    if (!stopRoutes.has(st.stop_id)) stopRoutes.set(st.stop_id, new Set());
    stopRoutes.get(st.stop_id).add(trip[0]);
  }

  // Przystanki (tylko te, z których coś odjeżdża)
  const stops = [];
  for (const s of rows(read('stops.txt'))) {
    if (!byStop.has(s.stop_id)) continue;
    const lines = [...stopRoutes.get(s.stop_id)].sort((a, b) => a.localeCompare(b, 'pl', { numeric: true }));
    const kinds = new Set(lines.map((r) => routes[r]?.t));
    const mask = (kinds.has('tram') ? 1 : 0) | (kinds.has('bus') ? 2 : 0);
    stops.push([s.stop_id, s.stop_code, s.stop_name.trim(), round5(+s.stop_lat), round5(+s.stop_lon), mask, lines]);
  }

  // Przebiegi: najczęściej używany kształt dla każdej linii i kierunku
  const wanted = new Map(); // shapeId -> [routeId, dir]
  for (const [key, counts] of shapeUse) {
    const [routeId, dir] = key.split('|');
    const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (best) wanted.set(best, [routeId, dir]);
  }
  const shapePoints = new Map();
  for (const p of rows(read('shapes.txt'))) {
    if (!wanted.has(p.shape_id)) continue;
    if (!shapePoints.has(p.shape_id)) shapePoints.set(p.shape_id, []);
    shapePoints.get(p.shape_id).push([Number(p.shape_pt_sequence), +p.shape_pt_lon, +p.shape_pt_lat]);
  }
  const shapesByRoute = {};
  for (const [shapeId, pts] of shapePoints) {
    const [routeId, dir] = wanted.get(shapeId);
    pts.sort((a, b) => a[0] - b[0]);
    const line = simplify(pts.map(([, lon, lat]) => [lon, lat]), 4).map(([lon, lat]) => [round5(lon), round5(lat)]);
    (shapesByRoute[routeId] ??= {})[dir] = line;
  }

  // Zapis
  await rm(DATA_DIR, { recursive: true, force: true });
  await rm(PUBLIC_DIR, { recursive: true, force: true });
  await mkdir(path.join(DATA_DIR, 'stops'), { recursive: true });
  await mkdir(path.join(PUBLIC_DIR, 'shapes'), { recursive: true });

  const calendarOut = Object.fromEntries(Object.entries(calendar).map(([k, v]) => [k, [...v]]));
  const version = feedInfo.feed_version || 'unknown';
  await writeFile(path.join(DATA_DIR, 'meta.json'), JSON.stringify({
    version,
    validFrom: feedInfo.feed_start_date,
    validTo: feedInfo.feed_end_date,
    generatedAt: new Date().toISOString(),
    routes,
    headsigns,
    calendar: calendarOut,
    trips,
  }));

  let departures = 0;
  for (const [stopId, all] of byStop) {
    // Na przystanku końcowym nikt nie wsiada, więc nie pokazujemy go jako odjazdu.
    const list = all.filter(([tripId, , seq]) => seq !== lastSeq.get(tripId));
    list.sort((a, b) => a[1] - b[1]);
    departures += list.length;
    await writeFile(path.join(DATA_DIR, 'stops', `${stopId}.json`), JSON.stringify(list));
  }

  await writeFile(path.join(PUBLIC_DIR, 'network.json'), JSON.stringify({
    version,
    stops,
    routes: Object.entries(routes).map(([id, r]) => [id, r.n, r.t]),
  }));
  for (const [routeId, dirs] of Object.entries(shapesByRoute)) {
    await writeFile(path.join(PUBLIC_DIR, 'shapes', `${encodeURIComponent(routeId)}.json`), JSON.stringify(dirs));
  }

  console.log(
    `GTFS ${version}: ${stops.length} przystanków, ${Object.keys(routes).length} linii, ` +
      `${Object.keys(trips).length} kursów, ${departures} odjazdów — ${((Date.now() - started) / 1000).toFixed(1)} s`,
  );
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('scripts/build-gtfs.mjs')) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
