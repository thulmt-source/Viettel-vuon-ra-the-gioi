import { geoCentroid, geoGraticule, geoMercator, geoPath } from 'd3-geo';
import { feature, merge } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { Feature, FeatureCollection, Geometry, MultiPolygon } from 'geojson';
import worldAtlasRaw from 'world-atlas/countries-50m.json';

/**
 * Conformal Mercator coordinate space (16:9 ratio matching desktop frame).
 * Excludes Antarctica (ISO 010) because Mercator diverges toward the poles;
 * all 240 remaining countries and territories fit completely uncropped.
 */
export const WORLD_WIDTH = 1200;
export const WORLD_HEIGHT = 675;
export const WORLD_VIEWBOX = `0 0 ${WORLD_WIDTH} ${WORLD_HEIGHT}`;

/** Scale factor mapping Mercator 1200x675 space into Three.js world XZ units */
export const MAP_WORLD_SCALE = 0.2;
export const WORLD_3D_WIDTH = WORLD_WIDTH * MAP_WORLD_SCALE; // 240
export const WORLD_3D_HEIGHT = WORLD_HEIGHT * MAP_WORLD_SCALE; // 135

const ANTARCTICA_NUMERIC_ID = '010';

export interface WorldCountryFeature extends Feature<Geometry, { name?: string }> {
  numericId: string;
}

const topology = worldAtlasRaw as unknown as Topology<{
  countries: GeometryCollection<{ name?: string }>;
  land: GeometryCollection;
}>;

const rawCountries = feature(
  topology,
  topology.objects.countries,
) as FeatureCollection<Geometry, { name?: string }>;

export const WORLD_COUNTRIES: WorldCountryFeature[] = rawCountries.features
  .map((f) => ({
    ...f,
    numericId: String(f.id ?? '').padStart(3, '0'),
  }))
  .filter((f) => f.numericId !== ANTARCTICA_NUMERIC_ID);

export const WORLD_COUNTRY_FEATURES_MAP: Record<string, WorldCountryFeature> = {};
for (const f of WORLD_COUNTRIES) {
  WORLD_COUNTRY_FEATURES_MAP[f.numericId] = f;
}

const NO_AQ_COLLECTION: FeatureCollection<Geometry, { name?: string }> = {
  type: 'FeatureCollection',
  features: WORLD_COUNTRIES,
};

/**
 * Seamless merged landmass MultiPolygon (ZERO internal borders between unrelated countries!)
 * built directly from Natural Earth 50m TopoJSON using topojson-client merge().
 */
const nonAqTopoGeometries = topology.objects.countries.geometries.filter(
  (g): g is Extract<(typeof topology.objects.countries.geometries)[number], { type: 'Polygon' | 'MultiPolygon' }> =>
    String(g.id ?? '').padStart(3, '0') !== ANTARCTICA_NUMERIC_ID &&
    (g.type === 'Polygon' || g.type === 'MultiPolygon'),
);

export const MERGED_LAND_MULTIPOLYGON: MultiPolygon = merge(
  topology as unknown as Topology,
  nonAqTopoGeometries,
);

/**
 * Single authoritative conformal Mercator projection (d3-geo geoMercator).
 * Preserves local angles and Vietnam's upright geographic silhouette (h/w ≈ 2.105,
 * matching Earth's true Δlat / (Δlon·cos(16°)) ≈ 2.098).
 */
export const baseProjection = geoMercator()
  .rotate([0, 0])
  .fitExtent(
    [
      [24, 18],
      [WORLD_WIDTH - 24, WORLD_HEIGHT - 18],
    ],
    NO_AQ_COLLECTION,
  );

export const basePathGenerator = geoPath(baseProjection);

// Clipped graticule retained only for the optional non-WebGL SVG fallback
const clippedGraticule = geoGraticule()
  .extent([
    [-180, -60],
    [180, 84],
  ])
  .step([30, 30]);

export const GRATICULE_PATH = basePathGenerator(clippedGraticule()) || '';
export const LAND_PATH = basePathGenerator(NO_AQ_COLLECTION) || '';

// World ocean bounds in Mercator coordinates covering [-180..180, -62..85]
const OCEAN_NW = baseProjection([-180, 85]) || [0, 0];
const OCEAN_SE = baseProjection([180, -62]) || [WORLD_WIDTH, WORLD_HEIGHT];
export const OCEAN_BOUNDS = {
  x: Math.min(0, OCEAN_NW[0]),
  y: Math.min(0, OCEAN_NW[1]),
  width: Math.max(WORLD_WIDTH, OCEAN_SE[0] - OCEAN_NW[0]),
  height: Math.max(WORLD_HEIGHT, OCEAN_SE[1] - OCEAN_NW[1]),
};

/** Precomputed SVG paths and geographic centroids for every country (also used for SVG fallback) */
export interface CountryGeometryCache {
  numericId: string;
  name: string;
  d: string;
  centroidLonLat: [number, number];
  centroidXY: [number, number];
  centroidXZ: [number, number];
}

export const COUNTRY_GEOMETRY_MAP: Record<string, CountryGeometryCache> = {};
export const COUNTRY_GEOMETRIES: CountryGeometryCache[] = [];

/** Convert 2D Mercator (mx, my) into Three.js horizontal XZ world coordinates */
export function mercatorXYToWorldXZ(mx: number, my: number): [number, number] {
  return [
    (mx - WORLD_WIDTH / 2) * MAP_WORLD_SCALE,
    (my - WORLD_HEIGHT / 2) * MAP_WORLD_SCALE,
  ];
}

/** Convert geographic (lon, lat) into Three.js horizontal XZ world coordinates */
export function lonLatToWorldXZ(lon: number, lat: number): [number, number] {
  const [mx, my] = (baseProjection([lon, lat]) as [number, number]) || [
    WORLD_WIDTH / 2,
    WORLD_HEIGHT / 2,
  ];
  return mercatorXYToWorldXZ(mx, my);
}

for (const f of WORLD_COUNTRIES) {
  const d = basePathGenerator(f) || '';
  if (!d) continue;
  const centroidLonLat = geoCentroid(f) as [number, number];
  const projected = (baseProjection(centroidLonLat) as [number, number]) || [
    WORLD_WIDTH / 2,
    WORLD_HEIGHT / 2,
  ];
  const item: CountryGeometryCache = {
    numericId: f.numericId,
    name: f.properties?.name || '',
    d,
    centroidLonLat,
    centroidXY: [projected[0], projected[1]],
    centroidXZ: mercatorXYToWorldXZ(projected[0], projected[1]),
  };
  COUNTRY_GEOMETRIES.push(item);
  COUNTRY_GEOMETRY_MAP[f.numericId] = item;
}

/**
 * Extract antimeridian-clipped 2D projected polygon rings from any GeoJSON geometry
 * using d3-geo's streaming clip engine (guarantees zero horizontal wrap artifacts).
 */
export function extractProjectedRings(geom: Geometry | Feature): Array<Array<[number, number]>> {
  const rings: Array<Array<[number, number]>> = [];
  let current: Array<[number, number]> | null = null;

  const ctx = {
    moveTo(x: number, y: number) {
      current = [[x, y]];
    },
    lineTo(x: number, y: number) {
      if (current) current.push([x, y]);
    },
    closePath() {
      if (current && current.length >= 3) {
        rings.push(current);
      }
      current = null;
    },
    arc() {},
    rect() {},
    bezierCurveTo() {},
    quadraticCurveTo() {},
  };

  geoPath(baseProjection)
    .context(ctx as unknown as CanvasRenderingContext2D)(geom as unknown as Feature);

  return rings;
}

/**
 * Origin hub for symbolic telecom expansion curves: Hanoi, Vietnam (105.85°E, 21.03°N).
 * Explicitly labelled as symbolic expansion paths rather than physical submarine cables.
 */
export const VIETNAM_HUB_LONLAT: [number, number] = [105.85, 21.03];
export const VIETNAM_HUB_XY: [number, number] = (baseProjection(VIETNAM_HUB_LONLAT) as [
  number,
  number,
]) || [WORLD_WIDTH / 2, WORLD_HEIGHT / 2];
export const VIETNAM_HUB_XZ: [number, number] = mercatorXYToWorldXZ(
  VIETNAM_HUB_XY[0],
  VIETNAM_HUB_XY[1],
);

/**
 * Dedicated geographic layer for Vietnam's archipelagos (Biển Đông).
 * NEVER simplified, NEVER merged into continent meshes, ALWAYS rendered in #EE0033.
 */
export interface ArchipelagoIsland {
  name: string;
  lonLat: [number, number];
  xy: [number, number];
  xz: [number, number];
  radius: number;
}

export interface ArchipelagoGroup {
  id: 'hoang-sa' | 'truong-sa';
  label: string;
  labelSub: string;
  labelFull: string;
  labelOffsetXY: [number, number];
  centerLonLat: [number, number];
  centerXY: [number, number];
  centerXZ: [number, number];
  islands: ArchipelagoIsland[];
}

function buildIsland(name: string, lon: number, lat: number, radius: number): ArchipelagoIsland {
  const xy = (baseProjection([lon, lat]) as [number, number]) || [0, 0];
  return {
    name,
    lonLat: [lon, lat],
    xy,
    xz: mercatorXYToWorldXZ(xy[0], xy[1]),
    radius,
  };
}

export const VIETNAM_ARCHIPELAGOS: ArchipelagoGroup[] = [
  {
    id: 'hoang-sa',
    label: 'Quần đảo Hoàng Sa',
    labelSub: '(Việt Nam)',
    labelFull: 'Quần đảo Hoàng Sa (Việt Nam)',
    labelOffsetXY: [8, -2],
    centerLonLat: [112.0, 16.5],
    centerXY: (baseProjection([112.0, 16.5]) as [number, number]) || [0, 0],
    centerXZ: lonLatToWorldXZ(112.0, 16.5),
    islands: [
      buildIsland('Hoàng Sa', 111.61, 16.53, 1.05),
      buildIsland('Phú Lâm', 112.34, 16.84, 0.95),
      buildIsland('Tri Tôn', 111.2, 15.78, 0.85),
      buildIsland('Quang Hòa', 111.71, 16.45, 0.78),
      buildIsland('Linh Côn', 112.73, 16.66, 0.78),
      buildIsland('Bạch Quy', 112.27, 16.05, 0.72),
    ],
  },
  {
    id: 'truong-sa',
    label: 'Quần đảo Trường Sa',
    labelSub: '(Việt Nam)',
    labelFull: 'Quần đảo Trường Sa (Việt Nam)',
    labelOffsetXY: [9, 3],
    centerLonLat: [113.8, 9.6],
    centerXY: (baseProjection([113.8, 9.6]) as [number, number]) || [0, 0],
    centerXZ: lonLatToWorldXZ(113.8, 9.6),
    islands: [
      buildIsland('Trường Sa', 111.92, 8.64, 1.05),
      buildIsland('Song Tử Tây', 114.33, 11.43, 0.92),
      buildIsland('Nam Yết', 114.37, 10.18, 0.86),
      buildIsland('Sinh Tồn', 114.33, 9.89, 0.86),
      buildIsland('Sơn Ca', 114.48, 10.38, 0.78),
      buildIsland('Phan Vinh', 113.68, 8.97, 0.78),
      buildIsland('Thuyền Chài', 113.31, 8.17, 0.72),
      buildIsland('An Bang', 112.92, 7.89, 0.72),
    ],
  },
];

export const EAST_SEA_LABEL_XY: [number, number] = (baseProjection([113.2, 13.5]) as [
  number,
  number,
]) || [0, 0];
export const EAST_SEA_LABEL_XZ: [number, number] = mercatorXYToWorldXZ(
  EAST_SEA_LABEL_XY[0],
  EAST_SEA_LABEL_XY[1],
);

/**
 * Compute refined quadratic Bezier arc strictly in Mercator projection coordinates
 * (retained for the optional non-WebGL SVG fallback).
 */
export function buildSymbolicArcPath(
  fromXY: [number, number],
  toXY: [number, number],
  isoAlpha2: string,
): { d: string; cp: [number, number]; lengthEstimate: number } {
  const [x1, y1] = fromXY;
  const [x2, y2] = toXY;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);

  let lift = Math.min(dist * 0.24, 120);
  let nx = 0;
  let ny = -1;

  if (isoAlpha2 === 'KH') {
    lift = 14;
    nx = -0.6;
    ny = 0.8;
  } else if (isoAlpha2 === 'LA') {
    lift = 13;
    nx = -0.85;
    ny = -0.5;
  } else if (isoAlpha2 === 'MM') {
    lift = 22;
    nx = -0.2;
    ny = -0.98;
  } else if (isoAlpha2 === 'TL') {
    lift = 34;
    nx = 0.65;
    ny = -0.75;
  } else if (isoAlpha2 === 'HT') {
    lift = 104;
    nx = 0;
    ny = -1;
  } else if (isoAlpha2 === 'DO') {
    lift = 132;
    nx = 0.04;
    ny = -1;
  } else if (isoAlpha2 === 'PE') {
    lift = 68;
    nx = -0.04;
    ny = -1;
  } else if (isoAlpha2 === 'CM') {
    lift = 52;
    nx = -0.05;
    ny = -1;
  } else if (isoAlpha2 === 'BI') {
    lift = 44;
    nx = 0;
    ny = -1;
  } else if (isoAlpha2 === 'TZ') {
    lift = 42;
    nx = 0.1;
    ny = 0.99;
  } else if (isoAlpha2 === 'MZ') {
    lift = 60;
    nx = 0.16;
    ny = 0.98;
  }

  const cpx = (x1 + x2) / 2 + nx * lift;
  const cpy = (y1 + y2) / 2 + ny * lift;

  const d = `M ${x1.toFixed(2)} ${y1.toFixed(2)} Q ${cpx.toFixed(2)} ${cpy.toFixed(2)} ${x2.toFixed(2)} ${y2.toFixed(2)}`;
  const lengthEstimate = Math.hypot(cpx - x1, cpy - y1) + Math.hypot(x2 - cpx, y2 - cpy);
  return { d, cp: [cpx, cpy], lengthEstimate };
}

/** Sample a point on a quadratic Bezier curve at parameter t in [0, 1] */
export function sampleQuadraticBezier(
  fromXY: [number, number],
  cp: [number, number],
  toXY: [number, number],
  t: number,
): [number, number] {
  const mt = 1 - t;
  const x = mt * mt * fromXY[0] + 2 * mt * t * cp[0] + t * t * toXY[0];
  const y = mt * mt * fromXY[1] + 2 * mt * t * cp[1] + t * t * toXY[1];
  return [x, y];
}

export function projectLonLat(lon: number, lat: number): [number, number] {
  return (baseProjection([lon, lat]) as [number, number]) || [WORLD_WIDTH / 2, WORLD_HEIGHT / 2];
}
