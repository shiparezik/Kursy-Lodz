import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Rozkład wygenerowany przy budowaniu musi trafić do funkcji serwerowej.
  outputFileTracingIncludes: {
    '/api/stops/[id]': ['./data/**/*'],
    '/api/live': ['./data/meta.json'],
  },
};

export default nextConfig;
