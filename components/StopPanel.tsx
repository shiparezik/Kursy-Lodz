'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { sortLines, type LiveAlert, type Network, type Stop, type StopResponse } from '@/lib/client/types';
import { DelayChip, IconButton, LineBadge, PanelHeader, minutesText } from './ui';

const REFRESH_MS = 15_000;

type Props = {
  stop: Stop;
  network: Network;
  alerts: LiveAlert[];
  favorite: boolean;
  onToggleFavorite: () => void;
  onClose: () => void;
  onShowVehicle: (vehicleId: string) => void;
  onShowLine: (routeId: string) => void;
};

export default function StopPanel({ stop, network, alerts, favorite, onToggleFavorite, onClose, onShowVehicle, onShowLine }: Props) {
  const [data, setData] = useState<StopResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [qr, setQr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const res = await fetch(`/api/stops/${encodeURIComponent(stop.id)}`, { cache: 'no-store' });
        if (!res.ok) throw new Error(res.status === 404 ? 'Brak rozkładu dla tego przystanku' : `Błąd serwera (${res.status})`);
        const json = (await res.json()) as StopResponse;
        if (cancelled) return;
        setData(json);
        setError(null);
        setUpdatedAt(new Date());
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Nie udało się pobrać odjazdów');
      } finally {
        // odświeżamy tylko widoczną kartę — w tle szkoda transferu
        if (!cancelled) timer = setTimeout(load, document.hidden ? REFRESH_MS * 4 : REFRESH_MS);
      }
    };
    load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [stop.id]);

  const showQr = async () => {
    if (qr) return setQr(null);
    const url = `${window.location.origin}/przystanek/${stop.code}`;
    setQr(await QRCode.toDataURL(url, { margin: 1, width: 360, color: { dark: '#111827', light: '#ffffff' } }));
  };

  const stopAlerts = alerts.filter((a) => a.stops.includes(stop.id) || a.routes.some((r) => stop.lines.includes(r)));
  const departures = data?.departures ?? [];

  return (
    <section aria-label={`Odjazdy: ${stop.name}`} className="flex max-h-full min-h-0 flex-col">
      <PanelHeader onClose={onClose}>
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-gray-400">Przystanek nr {stop.code}</p>
        <h2 className="mt-0.5 text-xl font-semibold leading-tight tracking-tight text-gray-900">{stop.name}</h2>
        <div className="mt-2.5 flex flex-wrap gap-1">
          {[...stop.lines].sort(sortLines).map((routeId) => {
            const r = network.routes.get(routeId);
            return (
              <button key={routeId} type="button" onClick={() => onShowLine(routeId)} className="transition hover:opacity-80" title="Pokaż linię na mapie">
                <LineBadge line={r?.name ?? routeId} type={r?.type ?? 'bus'} size="sm" />
              </button>
            );
          })}
        </div>
        <div className="mt-3 flex gap-2">
          <IconButton label={favorite ? 'Usuń z ulubionych' : 'Dodaj do ulubionych'} onClick={onToggleFavorite} active={favorite}>
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill={favorite ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
              <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />
            </svg>
            {favorite ? 'Zapisany' : 'Zapisz'}
          </IconButton>
          <IconButton label="Kod QR przystanku" onClick={showQr} active={!!qr}>
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM14 18h2M18 14h2" />
            </svg>
            Kod QR
          </IconButton>
        </div>
      </PanelHeader>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {qr && (
          <div className="flex flex-col items-center gap-2 border-b border-gray-100 bg-gray-50 px-5 py-4 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr} alt={`Kod QR przystanku ${stop.name}`} className="h-40 w-40 rounded-lg bg-white p-1 shadow-sm" />
            <p className="max-w-60 text-xs text-gray-500">Zeskanuj, aby otworzyć tablicę odjazdów tego przystanku na telefonie.</p>
          </div>
        )}

        {stopAlerts.map((a, i) => (
          <div key={i} className="mx-4 mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[13px] text-amber-900">
            <p className="font-semibold">{a.header || 'Utrudnienia'}</p>
            {a.description && <p className="mt-0.5 text-amber-800/90">{a.description}</p>}
          </div>
        ))}

        {data && !data.liveOk && (
          <p className="mx-4 mt-3 rounded-xl bg-gray-100 px-3.5 py-2.5 text-[13px] text-gray-600">
            Dane na żywo są chwilowo niedostępne — pokazujemy godziny z rozkładu.
          </p>
        )}

        {error && <p className="px-5 py-6 text-sm text-red-600">{error}</p>}

        {!data && !error && (
          <ul className="space-y-2 px-4 py-4" aria-busy="true">
            {Array.from({ length: 6 }).map((_, i) => (
              <li key={i} className="h-14 animate-pulse rounded-xl bg-gray-100" />
            ))}
          </ul>
        )}

        {data && departures.length === 0 && (
          <p className="px-5 py-8 text-center text-sm text-gray-500">W najbliższych 90 minutach nie ma odjazdów z tego przystanku.</p>
        )}

        {departures.length > 0 && (
          <ol className="divide-y divide-gray-100">
            {departures.map((d) => {
              const live = d.status === 'live';
              const delayed = live && Math.abs(d.delay) >= 60;
              const soon = d.inSeconds < 3600;
              return (
                <li key={`${d.tripId}-${d.scheduled}`}>
                  <button
                    type="button"
                    disabled={!d.vehicleId}
                    onClick={() => d.vehicleId && onShowVehicle(d.vehicleId)}
                    className="flex w-full items-center gap-3 px-5 py-3 text-left transition enabled:hover:bg-gray-50 disabled:cursor-default"
                  >
                    <LineBadge line={d.line} type={d.type} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium capitalize text-gray-900">{d.headsign.toLowerCase()}</span>
                      <span className="mt-0.5 flex items-center gap-2">
                        <DelayChip delay={d.delay} live={live} />
                        {d.status === 'stale' && <span className="text-[11px] text-gray-400">brak sygnału</span>}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className={`block text-lg font-semibold tabular-nums ${live ? 'text-emerald-700' : 'text-gray-900'}`}>
                        {soon ? minutesText(d.inSeconds) : d.expected}
                      </span>
                      <span className="block text-[11px] tabular-nums text-gray-400">
                        {delayed ? (
                          <>
                            <s>{d.scheduled}</s> {d.expected}
                          </>
                        ) : (
                          d.expected
                        )}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        )}
      </div>

      <footer className="border-t border-gray-100 px-5 py-2.5 text-[11px] text-gray-400">
        {updatedAt ? `Odświeżono ${updatedAt.toLocaleTimeString('pl-PL')}` : 'Wczytywanie…'} · odświeża się co 15 s
      </footer>
    </section>
  );
}
