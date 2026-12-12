'use client';

import type { LiveVehicle, Network } from '@/lib/client/types';
import { useNow } from '@/lib/client/useNow';
import { DelayChip, LineBadge, PanelHeader } from './ui';

type Props = {
  vehicle: LiveVehicle | null;
  network: Network;
  onClose: () => void;
  onShowStop: (stopId: string) => void;
  onShowLine: (routeId: string) => void;
};

const STATUS = ['dojeżdża do', 'stoi na', 'jedzie do'];

export default function VehiclePanel({ vehicle, network, onClose, onShowStop, onShowLine }: Props) {
  const now = useNow();
  if (!vehicle) {
    return (
      <section className="flex flex-col">
        <PanelHeader onClose={onClose}>
          <h2 className="text-lg font-semibold text-gray-900">Pojazd zakończył kurs</h2>
          <p className="mt-1 text-sm text-gray-500">Nie ma go już w danych na żywo — zjechał do zajezdni albo rozpoczyna kolejny kurs.</p>
        </PanelHeader>
      </section>
    );
  }
  const nextStop = vehicle.stopId ? network.stopsById.get(vehicle.stopId) : undefined;
  const ageS = Math.max(0, Math.round(now / 1000 - vehicle.ts));

  return (
    <section aria-label={`Pojazd linii ${vehicle.line}`} className="flex flex-col">
      <PanelHeader onClose={onClose}>
        <div className="flex items-center gap-3">
          <LineBadge line={vehicle.line} type={vehicle.type} size="lg" />
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-gray-400">
              {vehicle.type === 'tram' ? 'Tramwaj' : 'Autobus'} · nr boczny {vehicle.id}
            </p>
            <h2 className="truncate text-xl font-semibold capitalize leading-tight tracking-tight text-gray-900">
              → {vehicle.headsign.toLowerCase() || 'kierunek nieznany'}
            </h2>
          </div>
        </div>
      </PanelHeader>

      <dl className="grid grid-cols-2 gap-px bg-gray-100">
        <div className="bg-white px-5 py-3.5">
          <dt className="text-[11px] uppercase tracking-wider text-gray-400">Punktualność</dt>
          <dd className="mt-1">
            <DelayChip delay={vehicle.delay} />
          </dd>
        </div>
        <div className="bg-white px-5 py-3.5">
          <dt className="text-[11px] uppercase tracking-wider text-gray-400">Prędkość</dt>
          <dd className="mt-1 text-[15px] font-semibold tabular-nums text-gray-900">{vehicle.speed === null ? '—' : `${vehicle.speed} km/h`}</dd>
        </div>
      </dl>

      {nextStop && (
        <button
          type="button"
          onClick={() => onShowStop(nextStop.id)}
          className="flex items-center justify-between gap-3 border-t border-gray-100 px-5 py-3.5 text-left transition hover:bg-gray-50"
        >
          <span>
            <span className="block text-[11px] uppercase tracking-wider text-gray-400">
              {STATUS[vehicle.status ?? 2] ?? 'jedzie do'} przystanku
            </span>
            <span className="mt-0.5 block text-[15px] font-medium text-gray-900">{nextStop.name}</span>
          </span>
          <span className="text-sm font-medium text-blue-700">Odjazdy →</span>
        </button>
      )}

      <div className="flex items-center justify-between border-t border-gray-100 px-5 py-3">
        <button type="button" onClick={() => onShowLine(vehicle.routeId)} className="text-sm font-medium text-blue-700 hover:underline">
          Pokaż całą linię {vehicle.line}
        </button>
        <span className="text-[11px] text-gray-400">sygnał {ageS} s temu</span>
      </div>
    </section>
  );
}
