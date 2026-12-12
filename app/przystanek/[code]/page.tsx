import type { Metadata } from 'next';
import TransitApp from '@/components/TransitApp';

// Adres w kodzie QR przystanku: /przystanek/0482 otwiera od razu tablicę odjazdów.
export async function generateMetadata({ params }: PageProps<'/przystanek/[code]'>): Promise<Metadata> {
  const { code } = await params;
  return { title: `Przystanek ${code} — odjazdy · Kursy Łódź` };
}

export default async function StopPage({ params }: PageProps<'/przystanek/[code]'>) {
  const { code } = await params;
  return <TransitApp initialStopCode={decodeURIComponent(code)} />;
}
