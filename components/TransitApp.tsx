'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  distanceMeters,
  lineColor,
  loadNetwork,
  type Filter,
  type LiveResponse,
  type Network,
  type Route,
  type Selection,
  type Stop,
} from '@/lib/client/types';
import { useNow } from '@/lib/client/useNow';
import type { FocusRequest } from './MapView';
import LinePanel from './LinePanel';
import SearchBox from './SearchBox';
import StopPanel from './StopPanel';
import VehiclePanel from './VehiclePanel';

const MapView = dynamic(() => import('./MapView'), { ssr: false });

const LIVE_REFRESH_MS = 10_000;
const FAVORITES_KEY = 'kursy-lodz:ulubione';

// --- ulubione w localStorage (bez rozjazdu hydratacji) -----------------------
const favoriteListeners = new Set<() => void>();
let favoritesRaw: string | null = null;
function readFavorites() {
  if (favoritesRaw === null) favoritesRaw = localStorage.getItem(FAVORITES_KEY) ?? '[]';
  return favoritesRaw;
}
function writeFavorites(ids: string[]) {
  favoritesRaw = JSON.stringify(ids);
  localStorage.setItem(FAVORITES_KEY, favoritesRaw);
  favoriteListeners.forEach((l) => l());
}
function subscribeFavorites(listener: () => void) {
  favoriteListeners.add(listener);
  return () => favoriteListeners.delete(listener);
}

export default function TransitApp({ initialStopCode }: { initialStopCode?: string }) {
  const [network, setNetwork] = useState<Network | null>(null);
  const [networkError, setNetworkError] = useState<string | null>(null);
  const [live, setLive] = useState<LiveResponse | null>(null);
  const [liveError, setLiveError] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [selection, setSelection] = useState<Selection>(null);
  const [loadedShape, setLoadedShape] = useState<{ routeId: string; data: GeoJSON.FeatureCollection } | null>(null);
  const [focus, setFocus] = useState<FocusRequest | null>(null);
  const [userPosition, setUserPosition] = useState<{ lat: number; lon: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [sheetExpanded, setSheetExpanded] = useState(false);
  const focusKey = useRef(0);

  const now = useNow();
  const favoritesJson = useSyncExternalStore(subscribeFavorites, readFavorites, () => '[]');
  const favorites = useMemo(() => JSON.parse(favoritesJson) as string[], [favoritesJson]);

  const flyTo = useCallback((lon: number, lat: number, zoom?: number) => {
    focusKey.current += 1;
    setFocus({ lon, lat, zoom, key: focusKey.current });
  }, []);

  // sieć przystanków
  useEffect(() => {
    loadNetwork()
      .then((n) => {
        setNetwork(n);
        if (initialStopCode) {
          const stop = n.stopsByCode.get(initialStopCode.padStart(4, '0')) ?? n.stopsById.get(initialStopCode);
          if (stop) {
            setSelection({ kind: 'stop', id: stop.id });
            flyTo(stop.lon, stop.lat, 16);
          }
        }
      })
      .catch((e: Error) => setNetworkError(e.message));
  }, [initialStopCode, flyTo]);

  // pojazdy na żywo
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const res = await fetch('/api/live', { cache: 'no-store' });
        if (!res.ok) throw new Error(String(res.status));
        const json = (await res.json()) as LiveResponse;
        if (!cancelled) {
          setLive(json);
          setLiveError(false);
        }
      } catch {
        if (!cancelled) setLiveError(true);
      } finally {
        if (!cancelled) timer = setTimeout(tick, document.hidden ? LIVE_REFRESH_MS * 6 : LIVE_REFRESH_MS);
      }
    };
    tick();
    const onVisible = () => {
      if (!document.hidden) {
        clearTimeout(timer);
        tick();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // przebieg linii dla zaznaczonej linii lub pojazdu
  const vehicles = useMemo(() => live?.vehicles ?? [], [live]);
  const selectedVehicle = selection?.kind === 'vehicle' ? (vehicles.find((v) => v.id === selection.id) ?? null) : null;
  const shapeRouteId = selection?.kind === 'line' ? selection.id : selection?.kind === 'vehicle' ? selectedVehicle?.routeId : undefined;

  const routeShape = shapeRouteId && loadedShape?.routeId === shapeRouteId ? loadedShape.data : null;

  useEffect(() => {
    if (!shapeRouteId || !network) return;
    const route = network.routes.get(shapeRouteId);
    let cancelled = false;
    fetch(`/data/shapes/${encodeURIComponent(shapeRouteId)}.json`)
      .then((r) => (r.ok ? (r.json() as Promise<Record<string, [number, number][]>>) : ({} as Record<string, [number, number][]>)))
      .then((dirs) => {
        if (cancelled) return;
        const color = lineColor(route?.type ?? 'bus', route?.name ?? shapeRouteId);
        setLoadedShape({
          routeId: shapeRouteId,
          data: {
          type: 'FeatureCollection',
          features: Object.entries(dirs).map(([dir, coords]) => ({
            type: 'Feature',
            properties: { dir, color },
            geometry: { type: 'LineString', coordinates: coords as GeoJSON.Position[] },
          })),
          },
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [shapeRouteId, network]);

  // adres strony odpowiada wybranemu przystankowi, więc link można wysłać dalej
  useEffect(() => {
    if (!network) return;
    const stop = selection?.kind === 'stop' ? network.stopsById.get(selection.id) : undefined;
    const target = stop ? `/przystanek/${stop.code}` : '/';
    if (window.location.pathname !== target) window.history.replaceState(null, '', target);
    document.title = stop ? `${stop.name} — odjazdy · Kursy Łódź` : 'Kursy Łódź — komunikacja miejska na żywo';
  }, [selection, network]);

  const nearby = useMemo(() => {
    if (!network || !userPosition) return [];
    return network.stops
      .map((s) => ({ s, d: distanceMeters(userPosition.lat, userPosition.lon, s.lat, s.lon) }))
      .filter((x) => x.d < 800)
      .sort((a, b) => a.d - b.d)
      .slice(0, 6)
      .map((x) => x.s);
  }, [network, userPosition]);

  const select = useCallback(
    (next: Selection) => {
      setSelection(next);
      setSheetExpanded(false);
      if (!network || !next) return;
      if (next.kind === 'stop') {
        const s = network.stopsById.get(next.id);
        if (s) flyTo(s.lon, s.lat);
      } else if (next.kind === 'vehicle') {
        const v = vehicles.find((x) => x.id === next.id);
        if (v) flyTo(v.lon, v.lat);
      }
    },
    [network, vehicles, flyTo],
  );

  const locate = () => {
    if (!navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const p = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        setUserPosition(p);
        setLocating(false);
        flyTo(p.lon, p.lat, 16);
      },
      () => setLocating(false),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  const toggleFavorite = (id: string) =>
    writeFavorites(favorites.includes(id) ? favorites.filter((x) => x !== id) : [id, ...favorites].slice(0, 12));

  if (networkError) {
    return <div className="flex h-dvh items-center justify-center p-6 text-center text-gray-600">{networkError}. Odśwież stronę.</div>;
  }

  const selectedStop: Stop | undefined = selection?.kind === 'stop' ? network?.stopsById.get(selection.id) : undefined;
  const selectedRoute: Route | undefined = selection?.kind === 'line' ? network?.routes.get(selection.id) : undefined;
  const trams = vehicles.filter((v) => v.type === 'tram').length;
  const buses = vehicles.length - trams;
  const ageS = live ? Math.max(0, Math.round(now / 1000 - live.feedTimestamp)) : null;

  const panel =
    network && selection ? (
      selectedStop ? (
        <StopPanel
          key={selectedStop.id}
          stop={selectedStop}
          network={network}
          alerts={live?.alerts ?? []}
          favorite={favorites.includes(selectedStop.id)}
          onToggleFavorite={() => toggleFavorite(selectedStop.id)}
          onClose={() => setSelection(null)}
          onShowVehicle={(id) => select({ kind: 'vehicle', id })}
          onShowLine={(id) => select({ kind: 'line', id })}
        />
      ) : selection.kind === 'vehicle' ? (
        <VehiclePanel
          vehicle={selectedVehicle}
          network={network}
          onClose={() => setSelection(null)}
          onShowStop={(id) => select({ kind: 'stop', id })}
          onShowLine={(id) => select({ kind: 'line', id })}
        />
      ) : selectedRoute ? (
        <LinePanel
          route={selectedRoute}
          vehicles={vehicles}
          network={network}
          onClose={() => setSelection(null)}
          onShowVehicle={(id) => select({ kind: 'vehicle', id })}
        />
      ) : null
    ) : null;

  return (
    <main className="relative h-dvh w-full overflow-hidden bg-[#f2efe9]">
      {network && (
        <MapView
          network={network}
          vehicles={vehicles}
          filter={filter}
          selection={selection}
          routeShape={routeShape}
          userPosition={userPosition}
          focus={focus}
          onSelect={select}
        />
      )}

      {/* górny pasek: wyszukiwarka + filtry */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 p-3 md:w-[420px] md:p-4">
        <div className="pointer-events-auto">
          {network ? (
            <SearchBox
              network={network}
              favorites={favorites}
              nearby={nearby}
              onPickStop={(s) => select({ kind: 'stop', id: s.id })}
              onPickLine={(r) => select({ kind: 'line', id: r.id })}
            />
          ) : (
            <div className="h-12 animate-pulse rounded-full bg-white/80 shadow" />
          )}
        </div>
        <div className="pointer-events-auto mt-2.5 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
          {(
            [
              ['all', 'Wszystko', vehicles.length],
              ['tram', 'Tramwaje', trams],
              ['bus', 'Autobusy', buses],
            ] as const
          ).map(([value, label, count]) => (
            <button
              key={value}
              type="button"
              onClick={() => setFilter(value)}
              aria-pressed={filter === value}
              className={`flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium shadow-[0_1px_3px_rgba(0,0,0,0.18)] transition ${
                filter === value ? 'bg-[#e8f0fe] text-[#174ea6] ring-1 ring-[#aecbfa]' : 'bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              {value !== 'all' && <span className="h-2 w-2 rounded-full" style={{ background: value === 'tram' ? '#d7263d' : '#1d5fd1' }} />}
              {label}
              {live && <span className="tabular-nums text-gray-400">{count}</span>}
            </button>
          ))}
        </div>
      </div>

      {/* status danych na żywo */}
      <div className="pointer-events-none absolute right-3 top-3 z-10 hidden md:block">
        <div className="pointer-events-auto flex items-center gap-2 rounded-full bg-white/95 px-3.5 py-2 text-[12px] text-gray-600 shadow-[0_1px_4px_rgba(0,0,0,0.18)]">
          {liveError ? (
            <>
              <span className="h-2 w-2 rounded-full bg-red-500" /> Brak połączenia z danymi na żywo
            </>
          ) : live ? (
            <>
              <span className="live-dot" /> Na żywo · {vehicles.length} pojazdów · dane sprzed {ageS} s
            </>
          ) : (
            'Łączenie z ZDiT…'
          )}
        </div>
      </div>

      {/* przycisk lokalizacji */}
      <button
        type="button"
        onClick={locate}
        aria-label="Pokaż moją lokalizację"
        title="Moja lokalizacja"
        className={`absolute right-[10px] z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-[0_1px_4px_rgba(0,0,0,0.25)] transition hover:bg-gray-50 ${
          panel ? 'bottom-[calc(50dvh+12px)] md:bottom-[124px]' : 'bottom-[124px]'
        }`}
      >
        <svg viewBox="0 0 24 24" className={`h-5 w-5 ${userPosition ? 'text-[#1a73e8]' : 'text-gray-600'} ${locating ? 'animate-pulse' : ''}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
        </svg>
      </button>

      {/* panel: z lewej na komputerze, wysuwany od dołu na telefonie */}
      {panel && (
        <aside
          className={`absolute inset-x-0 bottom-0 z-20 flex flex-col overflow-hidden rounded-t-3xl bg-white shadow-[0_-4px_24px_rgba(0,0,0,0.18)] transition-[height] duration-300 md:inset-x-auto md:bottom-auto md:left-4 md:top-[124px] md:h-auto md:max-h-[calc(100dvh-140px)] md:w-[388px] md:rounded-2xl md:shadow-xl ${
            sheetExpanded ? 'h-[88dvh]' : 'h-[50dvh]'
          }`}
        >
          <button
            type="button"
            onClick={() => setSheetExpanded((x) => !x)}
            className="flex h-6 shrink-0 items-center justify-center md:hidden"
            aria-label={sheetExpanded ? 'Zwiń panel' : 'Rozwiń panel'}
          >
            <span className="h-1.5 w-10 rounded-full bg-gray-300" />
          </button>
          <div className="flex min-h-0 flex-1 flex-col">{panel}</div>
        </aside>
      )}

      {!panel && network && (
        <p className="pointer-events-none absolute bottom-8 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-full bg-gray-900/80 px-4 py-2 text-[13px] text-white shadow-lg md:bottom-6">
          Kliknij przystanek albo pojazd, aby zobaczyć odjazdy
        </p>
      )}
    </main>
  );
}
