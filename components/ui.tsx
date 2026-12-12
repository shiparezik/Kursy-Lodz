import type { ReactNode } from 'react';
import { delayLabel, delayTone, lineColor, type TransportType } from '@/lib/client/types';

export function LineBadge({ line, type, size = 'md' }: { line: string; type: TransportType; size?: 'sm' | 'md' | 'lg' }) {
  const sizes = {
    sm: 'h-5 min-w-7 px-1.5 text-[11px] rounded-md',
    md: 'h-7 min-w-10 px-2 text-[13px] rounded-lg',
    lg: 'h-10 min-w-14 px-3 text-lg rounded-xl',
  };
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center font-bold tabular-nums text-white ${sizes[size]}`}
      style={{ background: lineColor(type, line) }}
      aria-label={`${type === 'tram' ? 'Tramwaj' : 'Autobus'} ${line}`}
    >
      {line}
    </span>
  );
}

const toneClass = {
  ok: 'bg-emerald-50 text-emerald-700 ring-emerald-600/15',
  warn: 'bg-amber-50 text-amber-700 ring-amber-600/20',
  late: 'bg-red-50 text-red-700 ring-red-600/20',
  early: 'bg-sky-50 text-sky-700 ring-sky-600/20',
  muted: 'bg-gray-100 text-gray-500 ring-gray-500/10',
};

export function DelayChip({ delay, live = true }: { delay: number | null; live?: boolean }) {
  const tone = live ? delayTone(delay) : 'muted';
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${toneClass[tone]}`}>
      {live && <span className="live-dot" aria-hidden="true" />}
      {live ? (delay === null ? 'na żywo' : delayLabel(delay)) : 'rozkład'}
    </span>
  );
}

export function PanelHeader({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  return (
    <div className="flex items-start gap-3 border-b border-gray-100 px-5 pb-4 pt-4">
      <div className="min-w-0 flex-1">{children}</div>
      <button
        type="button"
        onClick={onClose}
        className="-mr-1.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-gray-500 transition hover:bg-gray-100 hover:text-gray-900"
        aria-label="Zamknij"
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </div>
  );
}

export function IconButton({ children, label, onClick, active }: { children: ReactNode; label: string; onClick: () => void; active?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={`flex h-9 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition ${
        active ? 'border-amber-300 bg-amber-50 text-amber-800' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
      }`}
    >
      {children}
    </button>
  );
}

export function minutesText(seconds: number) {
  if (seconds <= 30) return 'teraz';
  const min = Math.round(seconds / 60);
  return `${min} min`;
}
