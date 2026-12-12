import type { NextRequest } from 'next/server';
import { computeDepartures, type LiveTrip } from '@/lib/arrivals';
import { getLiveSnapshot } from '@/lib/realtime';
import { getMeta, getStopSchedule } from '@/lib/schedule';

export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest, ctx: RouteContext<'/api/stops/[id]'>) {
  const { id } = await ctx.params;
  const [meta, rows] = await Promise.all([getMeta(), getStopSchedule(id)]);
  if (!rows) return Response.json({ error: 'Nie ma takiego przystanku' }, { status: 404 });

  // Gdy dane na żywo są niedostępne, nadal pokazujemy rozkład — z wyraźną informacją.
  let live: Map<string, LiveTrip> = new Map();
  let liveOk = true;
  let feedTimestamp: number | null = null;
  try {
    const snapshot = await getLiveSnapshot();
    live = snapshot.trips;
    feedTimestamp = snapshot.feedTimestamp;
  } catch (err) {
    console.error('live feed error', err);
    liveOk = false;
  }

  const departures = computeDepartures({ rows, meta, live, nowMs: Date.now() });
  return Response.json(
    { stopId: id, liveOk, feedTimestamp, scheduleVersion: meta.version, departures },
    { headers: { 'Cache-Control': 'public, s-maxage=8, stale-while-revalidate=10' } },
  );
}
