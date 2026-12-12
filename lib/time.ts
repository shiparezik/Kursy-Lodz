// Czas w strefie Europe/Warsaw, niezależnie od strefy serwera (Vercel działa w UTC).

const TZ = 'Europe/Warsaw';

const partsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export type LocalClock = {
  /** Data w formacie GTFS, np. "20261212" */
  date: string;
  /** Data poprzedniego dnia, potrzebna dla kursów po północy (np. 24:30:00) */
  previousDate: string;
  /** Sekundy od północy czasu lokalnego */
  seconds: number;
};

function gtfsDate(year: number, month: number, day: number) {
  return `${year}${String(month).padStart(2, '0')}${String(day).padStart(2, '0')}`;
}

export function localClock(nowMs: number): LocalClock {
  const p = Object.fromEntries(partsFormatter.formatToParts(new Date(nowMs)).map((x) => [x.type, x.value]));
  const year = Number(p.year);
  const month = Number(p.month);
  const day = Number(p.day);
  const prev = new Date(Date.UTC(year, month - 1, day - 1));
  return {
    date: gtfsDate(year, month, day),
    previousDate: gtfsDate(prev.getUTCFullYear(), prev.getUTCMonth() + 1, prev.getUTCDate()),
    seconds: Number(p.hour) * 3600 + Number(p.minute) * 60 + Number(p.second),
  };
}

/** 90840 -> "01:14" (godziny po północy zawijamy do zakresu 0–23) */
export function formatClock(seconds: number) {
  const s = ((Math.round(seconds) % 86400) + 86400) % 86400;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
