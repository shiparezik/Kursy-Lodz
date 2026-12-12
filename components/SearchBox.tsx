'use client';

import { useMemo, useState } from 'react';
import { fold, sortLines, type Network, type Route, type Stop } from '@/lib/client/types';
import { LineBadge } from './ui';

type Props = {
  network: Network;
  favorites: string[];
  nearby: Stop[];
  onPickStop: (stop: Stop) => void;
  onPickLine: (route: Route) => void;
};

type Result = { kind: 'line'; route: Route } | { kind: 'stop'; stop: Stop };

export default function SearchBox({ network, favorites, nearby, onPickStop, onPickLine }: Props) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);

  const results = useMemo<Result[]>(() => {
    const q = fold(query.trim());
    if (!q) return [];
    const lines = [...network.routes.values()]
      .filter((r) => fold(r.name) === q || (q.length >= 1 && fold(r.name).startsWith(q) && /^\w/.test(q)))
      .sort((a, b) => sortLines(a.name, b.name))
      .slice(0, 6)
      .map((route) => ({ kind: 'line' as const, route }));
    // numer ze słupka przystanku (np. 0482) też wyszukuje
    const byCode = /^\d{3,4}$/.test(q) ? network.stopsByCode.get(q.padStart(4, '0')) : undefined;
    const words = q.split(/\s+/);
    const seen = new Set<string>();
    const stops: Result[] = [];
    if (byCode) {
      stops.push({ kind: 'stop', stop: byCode });
      seen.add(byCode.id);
    }
    for (const s of network.stops) {
      if (stops.length >= 12) break;
      if (seen.has(s.id)) continue;
      const name = fold(s.name);
      if (words.every((w) => name.includes(w))) {
        stops.push({ kind: 'stop', stop: s });
        seen.add(s.id);
      }
    }
    return [...lines, ...stops];
  }, [query, network]);

  const favoriteStops = favorites.map((id) => network.stopsById.get(id)).filter((s): s is Stop => !!s);
  const pick = (r: Result) => {
    setOpen(false);
    setQuery('');
    if (r.kind === 'line') onPickLine(r.route);
    else onPickStop(r.stop);
  };

  const showSuggestions = open && !query.trim() && (favoriteStops.length > 0 || nearby.length > 0);

  return (
    <div className="relative">
      <div className="flex h-12 items-center gap-2 rounded-full bg-white pl-4 pr-2 shadow-[0_2px_6px_rgba(0,0,0,0.15),0_1px_2px_rgba(0,0,0,0.1)]">
        <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-gray-500" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-3.5-3.5" />
        </svg>
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && results[0]) pick(results[0]);
            if (e.key === 'Escape') (e.target as HTMLInputElement).blur();
          }}
          placeholder="Szukaj przystanku, numeru słupka lub linii"
          aria-label="Szukaj przystanku lub linii"
          className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-gray-900 outline-none placeholder:text-gray-500"
          enterKeyHint="search"
          autoComplete="off"
          spellCheck={false}
        />
        {query && (
          <button type="button" onClick={() => setQuery('')} className="flex h-8 w-8 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100" aria-label="Wyczyść">
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        )}
      </div>

      {open && results.length > 0 && (
        <ul className="absolute inset-x-0 top-14 z-30 max-h-[60vh] overflow-y-auto rounded-2xl bg-white py-1.5 shadow-xl ring-1 ring-black/5" role="listbox">
          {results.map((r) => (
            <li key={r.kind === 'line' ? `l-${r.route.id}` : `s-${r.stop.id}`}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(r)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-gray-50">
                {r.kind === 'line' ? (
                  <>
                    <LineBadge line={r.route.name} type={r.route.type} />
                    <span className="text-[15px] text-gray-900">{r.route.type === 'tram' ? 'Tramwaj' : 'Autobus'} — pojazdy na mapie</span>
                  </>
                ) : (
                  <StopRow stop={r.stop} />
                )}
              </button>
            </li>
          ))}
        </ul>
      )}

      {showSuggestions && (
        <div className="absolute inset-x-0 top-14 z-30 max-h-[60vh] overflow-y-auto rounded-2xl bg-white py-1.5 shadow-xl ring-1 ring-black/5">
          {favoriteStops.length > 0 && <p className="px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-gray-400">Ulubione</p>}
          {favoriteStops.map((s) => (
            <button key={`f-${s.id}`} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick({ kind: 'stop', stop: s })} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-gray-50">
              <StopRow stop={s} />
            </button>
          ))}
          {nearby.length > 0 && <p className="px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-gray-400">W pobliżu</p>}
          {nearby.map((s) => (
            <button key={`n-${s.id}`} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick({ kind: 'stop', stop: s })} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-gray-50">
              <StopRow stop={s} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function StopRow({ stop }: { stop: Stop }) {
  return (
    <>
      <span
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${stop.hasTram ? 'bg-red-50 text-red-600' : 'bg-blue-50 text-blue-600'}`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 21s-6-5.3-6-11a6 6 0 1112 0c0 5.7-6 11-6 11z" />
          <circle cx="12" cy="10" r="2" />
        </svg>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] text-gray-900">{stop.name}</span>
        <span className="block truncate text-[12px] text-gray-500">
          nr {stop.code} · {stop.lines.slice().sort(sortLines).slice(0, 8).join(', ')}
          {stop.lines.length > 8 ? '…' : ''}
        </span>
      </span>
    </>
  );
}
