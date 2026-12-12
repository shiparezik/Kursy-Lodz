'use client';

import { useEffect, useRef } from 'react';
import { Map as MlMap, NavigationControl, setWorkerUrl, getVersion, type GeoJSONSource, type MapMouseEvent } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { lineColor, type Filter, type LiveVehicle, type Network, type Selection } from '@/lib/client/types';

const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const ANIMATION_MS = 1200;

// worker kopiowany do public/ przez scripts/copy-map-worker.mjs
setWorkerUrl(`/vendor/maplibre-gl-worker-${getVersion()}.mjs`);

export type FocusRequest = { lon: number; lat: number; zoom?: number; key: number };

type Props = {
  network: Network;
  vehicles: LiveVehicle[];
  filter: Filter;
  selection: Selection;
  routeShape: GeoJSON.FeatureCollection | null;
  userPosition: { lat: number; lon: number } | null;
  focus: FocusRequest | null;
  onSelect: (selection: Selection) => void;
};

type Point = [number, number];

const empty: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

export default function MapView({ network, vehicles, filter, selection, routeShape, userPosition, focus, onSelect }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const readyRef = useRef(false);
  const onSelectRef = useRef(onSelect);
  const positionsRef = useRef(new Map<string, Point>());
  const animationRef = useRef<number | null>(null);
  const latestRef = useRef({ vehicles, filter, selection });

  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  // --- inicjalizacja mapy (raz) ---------------------------------------------
  useEffect(() => {
    if (!containerRef.current) return;
    const map = new MlMap({
      container: containerRef.current,
      style: STYLE_URL,
      center: [19.4576, 51.7592],
      zoom: 12.6,
      minZoom: 9,
      maxBounds: [
        [18.9, 51.5],
        [20.0, 52.0],
      ],
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
    });
    map.touchZoomRotate.disableRotation();
    map.addControl(new NavigationControl({ showCompass: false }), 'bottom-right');
    mapRef.current = map;

    map.on('load', () => {
      // budynki 3D i część ikon POI zasłaniają przystanki — mapa ma być czytelna jak plan miasta
      for (const layer of map.getStyle().layers) {
        if (layer.type === 'fill-extrusion' || layer.id.startsWith('poi')) map.setLayoutProperty(layer.id, 'visibility', 'none');
      }
      map.addSource('route', { type: 'geojson', data: empty });
      map.addSource('stops', {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: network.stops.map((s) => ({
            type: 'Feature',
            id: Number(s.id),
            properties: { id: s.id, name: s.name, kind: s.hasTram && s.hasBus ? 'both' : s.hasTram ? 'tram' : 'bus' },
            geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
          })),
        },
      });
      map.addSource('vehicles', { type: 'geojson', data: empty });
      map.addSource('me', { type: 'geojson', data: empty });

      map.addLayer({
        id: 'route-casing',
        type: 'line',
        source: 'route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 5, 16, 11] },
      });
      map.addLayer({
        id: 'route-line',
        type: 'line',
        source: 'route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 3, 16, 7],
          'line-opacity': ['match', ['get', 'dir'], '0', 0.95, 0.55],
        },
      });
      map.addLayer({
        id: 'stops',
        type: 'circle',
        source: 'stops',
        minzoom: 12.5,
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 12.5, 2.2, 15, 4.5, 18, 8],
          'circle-color': '#ffffff',
          'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 12.5, 1, 16, 2.2],
          'circle-stroke-color': ['match', ['get', 'kind'], 'tram', '#d7263d', 'bus', '#1d5fd1', '#6b3fd1'],
        },
      });
      map.addLayer({
        id: 'stop-selected',
        type: 'circle',
        source: 'stops',
        filter: ['==', ['get', 'id'], ''],
        paint: {
          'circle-radius': 9,
          'circle-color': '#111827',
          'circle-stroke-width': 4,
          'circle-stroke-color': '#ffffff',
        },
      });
      map.addLayer({
        id: 'stop-labels',
        type: 'symbol',
        source: 'stops',
        minzoom: 16,
        layout: {
          'text-field': ['get', 'name'],
          'text-font': ['Noto Sans Regular'],
          'text-size': 11,
          'text-offset': [0, 1.1],
          'text-anchor': 'top',
          'text-max-width': 9,
        },
        paint: { 'text-color': '#374151', 'text-halo-color': '#ffffff', 'text-halo-width': 1.4 },
      });
      map.addLayer({
        id: 'vehicles',
        type: 'circle',
        source: 'vehicles',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 6, 14, 11, 17, 14],
          'circle-color': ['get', 'color'],
          'circle-opacity': ['get', 'opacity'],
          'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 10, 1.5, 14, 2.5],
          'circle-stroke-color': ['get', 'ring'],
          'circle-stroke-opacity': ['get', 'opacity'],
        },
      });
      map.addLayer({
        id: 'vehicle-labels',
        type: 'symbol',
        source: 'vehicles',
        minzoom: 11.5,
        layout: {
          'text-field': ['get', 'line'],
          'text-font': ['Noto Sans Bold'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 11.5, 8, 14, 10, 17, 12],
          'text-allow-overlap': true,
          'text-ignore-placement': true,
        },
        paint: { 'text-color': '#ffffff', 'text-opacity': ['get', 'opacity'] },
      });
      map.addLayer({
        id: 'me-accuracy',
        type: 'circle',
        source: 'me',
        paint: { 'circle-radius': 16, 'circle-color': '#1a73e8', 'circle-opacity': 0.15 },
      });
      map.addLayer({
        id: 'me',
        type: 'circle',
        source: 'me',
        paint: { 'circle-radius': 7, 'circle-color': '#1a73e8', 'circle-stroke-width': 3, 'circle-stroke-color': '#ffffff' },
      });

      for (const layer of ['stops', 'vehicles', 'vehicle-labels']) {
        map.on('mouseenter', layer, () => (map.getCanvas().style.cursor = 'pointer'));
        map.on('mouseleave', layer, () => (map.getCanvas().style.cursor = ''));
      }
      map.on('click', (e: MapMouseEvent) => {
        const hit = map.queryRenderedFeatures(e.point, { layers: ['vehicles', 'stops'] })[0];
        if (!hit) return;
        const id = String(hit.properties?.id);
        onSelectRef.current(hit.layer.id === 'vehicles' ? { kind: 'vehicle', id } : { kind: 'stop', id });
      });

      readyRef.current = true;
      const { vehicles: v, filter: f, selection: s } = latestRef.current;
      drawVehicles(map, v, f, s, positionsRef.current, null);
    });

    return () => {
      readyRef.current = false;
      if (animationRef.current) cancelAnimationFrame(animationRef.current);
      map.remove();
      mapRef.current = null;
    };
  }, [network]);

  // --- pojazdy z płynnym przejściem między odczytami --------------------------
  useEffect(() => {
    latestRef.current = { vehicles, filter, selection };
    const map = mapRef.current;
    if (!map || !readyRef.current) return;
    if (animationRef.current) cancelAnimationFrame(animationRef.current);

    const from = new Map(positionsRef.current);
    const start = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / ANIMATION_MS);
      const eased = 1 - (1 - k) ** 3;
      drawVehicles(map, vehicles, filter, selection, positionsRef.current, { from, k: eased });
      if (k < 1) animationRef.current = requestAnimationFrame(step);
    };
    animationRef.current = requestAnimationFrame(step);
  }, [vehicles, filter, selection]);

  // --- zaznaczony przystanek -------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;
    map.setFilter('stop-selected', ['==', ['get', 'id'], selection?.kind === 'stop' ? selection.id : '']);
  }, [selection]);

  // --- przebieg linii ---------------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => {
      (map.getSource('route') as GeoJSONSource | undefined)?.setData(routeShape ?? empty);
      // po wybraniu linii pokazujemy ją w całości
      if (!routeShape || latestRef.current.selection?.kind !== 'line') return;
      const coords = routeShape.features.flatMap((f) => (f.geometry.type === 'LineString' ? f.geometry.coordinates : []));
      if (coords.length < 2) return;
      const lons = coords.map((c) => c[0]);
      const lats = coords.map((c) => c[1]);
      const mobile = window.innerWidth < 768;
      map.fitBounds(
        [
          [Math.min(...lons), Math.min(...lats)],
          [Math.max(...lons), Math.max(...lats)],
        ],
        {
          padding: mobile ? { top: 130, bottom: window.innerHeight * 0.5 + 20, left: 30, right: 30 } : { top: 80, bottom: 60, left: 440, right: 80 },
          duration: 900,
          maxZoom: 15,
        },
      );
    };
    if (readyRef.current) apply();
    else map.once('load', apply);
  }, [routeShape]);

  // --- moja lokalizacja -------------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;
    (map.getSource('me') as GeoJSONSource | undefined)?.setData(
      userPosition
        ? { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [userPosition.lon, userPosition.lat] } }
        : empty,
    );
  }, [userPosition]);

  // --- przelot do punktu ------------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focus) return;
    const go = () =>
      map.flyTo({
        center: [focus.lon, focus.lat],
        zoom: Math.max(map.getZoom(), focus.zoom ?? 15.5),
        // na telefonie panel zasłania dół ekranu, więc punkt przesuwamy wyżej
        offset: window.innerWidth < 768 ? [0, -window.innerHeight * 0.18] : [200, 0],
        duration: 900,
        essential: true,
      });
    if (readyRef.current) go();
    else map.once('load', go);
  }, [focus]);

  // MapLibre nadaje kontenerowi position: relative, więc rozmiar trzyma zewnętrzna warstwa
  return (
    <div className="absolute inset-0">
      <div ref={containerRef} className="h-full w-full" aria-label="Mapa komunikacji miejskiej w Łodzi" />
    </div>
  );
}

function ringColor(delay: number | null) {
  if (delay === null) return '#ffffff';
  if (delay >= 300) return '#ef4444';
  if (delay >= 120) return '#f59e0b';
  return '#ffffff';
}

function drawVehicles(
  map: MlMap,
  vehicles: LiveVehicle[],
  filter: Filter,
  selection: Selection,
  positions: Map<string, Point>,
  tween: { from: Map<string, Point>; k: number } | null,
) {
  const source = map.getSource('vehicles') as GeoJSONSource | undefined;
  if (!source) return;
  const selectedLine = selection?.kind === 'line' ? selection.id : null;
  const selectedVehicle = selection?.kind === 'vehicle' ? selection.id : null;

  const features: GeoJSON.Feature[] = [];
  for (const v of vehicles) {
    if (filter !== 'all' && v.type !== filter) continue;
    const target: Point = [v.lon, v.lat];
    const prev = tween?.from.get(v.id);
    const k = tween?.k ?? 1;
    const pos: Point = prev && distance(prev, target) < 0.02 ? [prev[0] + (target[0] - prev[0]) * k, prev[1] + (target[1] - prev[1]) * k] : target;
    positions.set(v.id, pos);
    const dimmed = (selectedLine && v.routeId !== selectedLine) || (selectedVehicle && v.id !== selectedVehicle);
    features.push({
      type: 'Feature',
      properties: {
        id: v.id,
        line: v.line,
        color: lineColor(v.type, v.line),
        ring: v.id === selectedVehicle ? '#111827' : ringColor(v.delay),
        opacity: dimmed ? 0.25 : 1,
      },
      geometry: { type: 'Point', coordinates: pos },
    });
  }
  // zaznaczony pojazd na wierzchu
  features.sort((a, b) => Number(a.properties?.opacity) - Number(b.properties?.opacity));
  source.setData({ type: 'FeatureCollection', features });
}

function distance(a: Point, b: Point) {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

