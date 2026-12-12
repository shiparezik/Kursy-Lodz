import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeDepartures, effectiveDelay, STALE_AFTER_S, type LiveTrip, type Meta, type ScheduleRow } from '../lib/arrivals.ts';
import { formatClock, localClock } from '../lib/time.ts';

// 12 grudnia 2026, 20:00:00 czasu polskiego (CET = UTC+1)
const NOW = Date.UTC(2026, 11, 12, 19, 0, 0);
const T = (h: number, m: number, s = 0) => h * 3600 + m * 60 + s;
const nowEpoch = NOW / 1000;

const meta: Meta = {
  routes: { '10A': { n: '10A', t: 'tram' }, '81B': { n: '81B', t: 'bus' } },
  headsigns: ['STOKI', 'RETKINIA'],
  calendar: { '20261212': [0], '20261211': [1] },
  trips: {
    tram1: ['10A', 0, 0, 0],
    tram2: ['10A', 0, 0, 0],
    bus1: ['81B', 1, 0, 1],
    night: ['81B', 1, 1, 1], // kurs z rozkładu na 11.12 po północy
    otherDay: ['81B', 1, 5, 1], // kalendarz nieaktywny
  },
};

const live = (entries: Record<string, LiveTrip>) => new Map(Object.entries(entries));

test('localClock liczy czas polski niezależnie od strefy serwera', () => {
  const c = localClock(NOW);
  assert.equal(c.date, '20261212');
  assert.equal(c.previousDate, '20261211');
  assert.equal(c.seconds, T(20, 0));
  assert.equal(localClock(Date.UTC(2026, 6, 1, 22, 30)).date, '20260702'); // lato, UTC+2
});

test('formatClock zawija godziny po północy', () => {
  assert.equal(formatClock(T(25, 14)), '01:14');
  assert.equal(formatClock(T(7, 5)), '07:05');
});

test('kurs bez danych na żywo pokazujemy wg rozkładu', () => {
  const rows: ScheduleRow[] = [['tram1', T(20, 5), 4]];
  const [d] = computeDepartures({ rows, meta, live: new Map(), nowMs: NOW });
  assert.equal(d.status, 'scheduled');
  assert.equal(d.inSeconds, 300);
  assert.equal(d.expected, '20:05');
  assert.equal(d.headsign, 'STOKI');
});

test('opóźnienie przenosi się na dalsze przystanki', () => {
  const rows: ScheduleRow[] = [['tram1', T(20, 5), 8]];
  const [d] = computeDepartures({ rows, meta, live: live({ tram1: { delay: 240, seq: 5, ts: nowEpoch - 10 } }), nowMs: NOW });
  assert.equal(d.status, 'live');
  assert.equal(d.delay, 240);
  assert.equal(d.expected, '20:09');
  assert.equal(d.inSeconds, 540);
});

test('pojazd, który minął przystanek, znika z listy', () => {
  const rows: ScheduleRow[] = [['tram1', T(20, 3), 3]];
  const out = computeDepartures({ rows, meta, live: live({ tram1: { delay: 0, seq: 4, ts: nowEpoch } }), nowMs: NOW });
  assert.equal(out.length, 0);
});

test('spóźniony kurs z rozkładowo minioną godziną nadal jest pokazany', () => {
  // wg rozkładu 19:58 (2 min temu), ale tramwaj ma +6 min i jeszcze nie dojechał
  const rows: ScheduleRow[] = [['tram1', T(19, 58), 6]];
  const [d] = computeDepartures({ rows, meta, live: live({ tram1: { delay: 360, seq: 6, ts: nowEpoch } }), nowMs: NOW });
  assert.equal(d.inSeconds, 240);
  assert.equal(d.expected, '20:04');
});

test('przyspieszenie liczymy tylko dla najbliższego przystanku', () => {
  const tooEarly: LiveTrip = { delay: -90, seq: 5, ts: nowEpoch };
  assert.equal(effectiveDelay(tooEarly, 5), -90);
  assert.equal(effectiveDelay(tooEarly, 6), -90);
  assert.equal(effectiveDelay(tooEarly, 9), 0);
});

test('stare dane na żywo nie zmieniają godziny i są oznaczone', () => {
  const rows: ScheduleRow[] = [['tram1', T(20, 5), 8]];
  const stale = live({ tram1: { delay: 600, seq: 5, ts: nowEpoch - STALE_AFTER_S - 1 } });
  const [d] = computeDepartures({ rows, meta, live: stale, nowMs: NOW });
  assert.equal(d.status, 'stale');
  assert.equal(d.delay, 0);
});

test('kurs po północy z rozkładu poprzedniego dnia', () => {
  const justAfterMidnight = Date.UTC(2026, 11, 11, 23, 10); // 12.12 00:10 w Polsce
  const rows: ScheduleRow[] = [['night', T(24, 20), 3]];
  const [d] = computeDepartures({ rows, meta, live: new Map(), nowMs: justAfterMidnight });
  assert.equal(d.inSeconds, 600);
  assert.equal(d.expected, '00:20');
});

test('nieaktywny kalendarz i kursy poza oknem są pomijane, wynik posortowany', () => {
  const rows: ScheduleRow[] = [
    ['otherDay', T(20, 2), 3],
    ['bus1', T(20, 10), 3],
    ['tram2', T(20, 1), 3],
    ['tram1', T(23, 0), 3],
  ];
  const out = computeDepartures({ rows, meta, live: new Map(), nowMs: NOW, windowMinutes: 60 });
  assert.deepEqual(out.map((d) => d.tripId), ['tram2', 'bus1']);
  assert.equal(out[1].type, 'bus');
});
