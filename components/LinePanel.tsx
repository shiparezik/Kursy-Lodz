'use client';

import type { LiveVehicle, Network, Route } from '@/lib/client/types';
import { DelayChip, LineBadge, PanelHeader } from './ui';

type Props = {
  route: Route;
  vehicles: LiveVehicle[];
  network: Network;
  onClose: () => void;
  onShowVehicle: (id: string) => void;
};

export default function LinePanel({ route, vehicles, network, onClose, onShowVehicle }: Props) {
  const onLine = vehicles.filter((v) => v.routeId === route.id).sort((a, b) => a.headsign.localeCompare(b.headsign, 'pl'));
  const late = onLine.filter((v) => (v.delay ?? 0) >= 120).length;

  return (
    <section aria-label={`Linia ${route.name}`} className="flex max-h-full min-h-0 flex-col">
      <PanelHeader onClose={onClose}>
        <div className="flex items-center gap-3">
          <LineBadge line={route.name} type={route.type} size="lg" />
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-gray-400">{route.type === 'tram' ? 'Linia tramwajowa' : 'Linia autobusowa'}</p>
            <h2 className="text-xl font-semibold tracking-tight text-gray-900">
              {onLine.length === 0 ? 'Brak pojazdów w trasie' : `${onLine.length} ${onLine.length === 1 ? 'pojazd' : onLine.length < 5 ? 'pojazdy' : 'pojazdów'} w trasie`}
            </h2>
            {onLine.length > 0 && <p className="text-[13px] text-gray-500">{late === 0 ? 'Wszystkie kursy w normie' : `${late} z opóźnieniem ponad 2 min`}</p>}
          </div>
        </div>
      </PanelHeader>
      {onLine.length === 0 && (
        <p className="px-5 py-5 text-sm text-gray-500">
          Linia o tej porze nie kursuje albo pojazdy jeszcze nie wyjechały z zajezdni. Przebieg trasy jest zaznaczony na mapie.
        </p>
      )}
      <ul className="min-h-0 flex-1 divide-y divide-gray-100 overflow-y-auto overscroll-contain">
        {onLine.map((v) => {
          const next = v.stopId ? network.stopsById.get(v.stopId) : undefined;
          return (
            <li key={v.id}>
              <button type="button" onClick={() => onShowVehicle(v.id)} className="flex w-full items-center gap-3 px-5 py-3 text-left transition hover:bg-gray-50">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium capitalize text-gray-900">→ {v.headsign.toLowerCase()}</span>
                  <span className="block truncate text-[12px] text-gray-500">{next ? `następny: ${next.name}` : `nr boczny ${v.id}`}</span>
                </span>
                <DelayChip delay={v.delay} />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
