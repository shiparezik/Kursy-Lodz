// Wyliczanie najbliższych odjazdów z przystanku.
//
// Źródła:
//  - rozkład (GTFS ZDiT): planowana godzina każdego kursu na każdym przystanku,
//  - dane na żywo (GTFS-RT ZDiT): dla kursu, który jest w trasie, opóźnienie w sekundach
//    i numer kolejny przystanku, do którego pojazd właśnie jedzie.
//
// Zasady (opisane też w README):
//  1. Kurs, którego pojazd minął już nasz przystanek (numer kolejny < numer z GTFS-RT), pomijamy.
//  2. Opóźnienie przenosimy na kolejne przystanki bez zmian — tramwaj spóźniony o 4 min
//     przed przystankiem A będzie spóźniony ok. 4 min także na przystanku C.
//  3. Przyspieszenie (ujemne opóźnienie) uwzględniamy tylko dla najbliższego przystanku.
//     Dalej zakładamy jazdę wg rozkładu, bo kierowca czeka na przystankach, żeby nie odjechać przed czasem.
//  4. Dane na żywo starsze niż STALE_AFTER_S traktujemy jako nieaktualne: pokazujemy rozkład
//     i oznaczamy pozycję jako „brak sygnału”.
//  5. Kurs bez danych na żywo (jeszcze nie wyjechał) pokazujemy wg rozkładu.

import { formatClock, localClock } from './time.ts';

export const STALE_AFTER_S = 180;

/** [id kursu, sekundy od północy dnia rozkładowego, numer kolejny przystanku w kursie] */
export type ScheduleRow = [string, number, number];
/** [id linii, indeks kierunku, indeks kalendarza, kierunek 0/1] */
export type TripMeta = [string, number, number, number];

export type Meta = {
  routes: Record<string, { n: string; t: 'tram' | 'bus' }>;
  headsigns: string[];
  calendar: Record<string, number[]>;
  trips: Record<string, TripMeta>;
};

export type LiveTrip = {
  /** Opóźnienie w sekundach (ujemne = przed czasem) */
  delay: number;
  /** Numer kolejny przystanku, którego dotyczy prognoza */
  seq: number;
  /** Czas pomiaru, sekundy epoki */
  ts: number;
  vehicleId?: string;
};

export type DepartureStatus = 'live' | 'stale' | 'scheduled';

export type Departure = {
  tripId: string;
  routeId: string;
  line: string;
  type: 'tram' | 'bus';
  headsign: string;
  scheduled: string;
  expected: string;
  /** Sekundy do odjazdu (może być lekko ujemne, gdy pojazd stoi na przystanku) */
  inSeconds: number;
  /** Uwzględnione opóźnienie w sekundach */
  delay: number;
  status: DepartureStatus;
  vehicleId?: string;
};

type Options = {
  rows: ScheduleRow[];
  meta: Meta;
  live: Map<string, LiveTrip>;
  nowMs: number;
  windowMinutes?: number;
  limit?: number;
};

export function effectiveDelay(live: LiveTrip, stopSeq: number) {
  if (live.delay >= 0) return live.delay;
  return stopSeq - live.seq <= 1 ? live.delay : 0;
}

export function computeDepartures({ rows, meta, live, nowMs, windowMinutes = 90, limit = 30 }: Options): Departure[] {
  const clock = localClock(nowMs);
  const nowEpoch = nowMs / 1000;
  const windowS = windowMinutes * 60;

  // Kurs z rozkładu na „wczoraj” z godziną 24:30 odjeżdża dziś o 00:30.
  const days = [
    { services: new Set(meta.calendar[clock.date] ?? []), now: clock.seconds },
    { services: new Set(meta.calendar[clock.previousDate] ?? []), now: clock.seconds + 86400 },
  ];

  const result: Departure[] = [];
  for (const day of days) {
    for (const [tripId, sec, seq] of rows) {
      // szybkie odrzucenie kursów spoza okna (z zapasem na opóźnienia)
      if (sec < day.now - 3 * 3600 || sec > day.now + windowS + 3600) continue;
      const trip = meta.trips[tripId];
      if (!trip || !day.services.has(trip[2])) continue;

      const rt = live.get(tripId);
      const fresh = rt !== undefined && nowEpoch - rt.ts <= STALE_AFTER_S;

      let delay = 0;
      let status: DepartureStatus = 'scheduled';
      if (rt && fresh) {
        if (seq < rt.seq) continue; // pojazd już minął ten przystanek
        delay = effectiveDelay(rt, seq);
        status = 'live';
      } else if (rt) {
        status = 'stale';
      }

      const inSeconds = sec + delay - day.now;
      const graceS = status === 'live' ? 30 : 60;
      if (inSeconds < -graceS || inSeconds > windowS) continue;

      const route = meta.routes[trip[0]];
      result.push({
        tripId,
        routeId: trip[0],
        line: route?.n ?? trip[0],
        type: route?.t ?? 'bus',
        headsign: meta.headsigns[trip[1]] ?? '',
        scheduled: formatClock(sec),
        expected: formatClock(sec + delay),
        inSeconds: Math.round(inSeconds),
        delay,
        status,
        vehicleId: rt?.vehicleId,
      });
    }
  }

  return result.sort((a, b) => a.inSeconds - b.inSeconds).slice(0, limit);
}
