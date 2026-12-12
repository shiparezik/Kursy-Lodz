import { getLiveSnapshot } from '@/lib/realtime';
import { getMeta } from '@/lib/schedule';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const [live, meta] = await Promise.all([getLiveSnapshot(), getMeta()]);
    const vehicles = live.vehicles.map((v) => {
      const trip = meta.trips[v.tripId];
      const route = meta.routes[v.routeId] ?? (trip ? meta.routes[trip[0]] : undefined);
      return {
        ...v,
        line: route?.n ?? v.routeId,
        type: route?.t ?? 'bus',
        headsign: trip ? (meta.headsigns[trip[1]] ?? '') : '',
      };
    });
    return Response.json(
      { feedTimestamp: live.feedTimestamp, vehicles, alerts: live.alerts },
      { headers: { 'Cache-Control': 'public, s-maxage=8, stale-while-revalidate=10' } },
    );
  } catch (err) {
    console.error('live feed error', err);
    return Response.json({ error: 'Brak połączenia z danymi na żywo ZDiT' }, { status: 502 });
  }
}
