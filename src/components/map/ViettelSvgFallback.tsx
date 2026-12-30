import { memo, useMemo } from 'react';
import {
  ALL_MARKETS,
  MARKET_TIMING,
  VIETNAM_NUMERIC_ID,
  type MarketRecord,
  type StoryStep,
} from '../../data/viettelData';
import {
  COUNTRY_GEOMETRY_MAP,
  EAST_SEA_LABEL_XY,
  MERGED_LAND_MULTIPOLYGON,
  OCEAN_BOUNDS,
  VIETNAM_ARCHIPELAGOS,
  VIETNAM_HUB_XY,
  WORLD_HEIGHT,
  WORLD_VIEWBOX,
  WORLD_WIDTH,
  basePathGenerator,
  buildSymbolicArcPath,
  projectLonLat,
} from './worldGeometry';

const MERGED_LAND_PATH = basePathGenerator(MERGED_LAND_MULTIPOLYGON) || '';
const VIETNAM_GEOM = COUNTRY_GEOMETRY_MAP[VIETNAM_NUMERIC_ID];

const StaticFallbackBase = memo(function StaticFallbackBase() {
  return (
    <g pointerEvents="none">
      <rect
        x={OCEAN_BOUNDS.x}
        y={OCEAN_BOUNDS.y}
        width={OCEAN_BOUNDS.width}
        height={OCEAN_BOUNDS.height}
        fill="#B5B5B5"
      />
      {/* Subtle 2.5D layered shadow silhouette matching matte 3D reference */}
      <path d={MERGED_LAND_PATH} fill="#656565" transform="translate(1.2, 2.2)" opacity={0.45} />
      <path
        d={MERGED_LAND_PATH}
        fill="#858585"
        stroke="#C8C8C8"
        strokeWidth={0.5}
        className="vgm-nonscaling"
      />
      {VIETNAM_GEOM && (
        <g>
          <path d={VIETNAM_GEOM.d} fill="#9B0022" transform="translate(0.5, 1.0)" opacity={0.55} />
          <path
            d={VIETNAM_GEOM.d}
            fill="#EE0033"
            stroke="#FF6B87"
            strokeWidth={0.55}
            className="vgm-nonscaling"
          />
        </g>
      )}
    </g>
  );
});

interface ViettelSvgFallbackProps {
  progress: number;
  activeStep: StoryStep;
  isFinale: boolean;
  isMobile: boolean;
  userZoom: number;
  focusIso: string | null;
  onSelectMarket: (market: MarketRecord) => void;
}

/** Minimal monochrome SVG fallback strictly for browsers/devices without WebGL */
export function ViettelSvgFallback({
  progress,
  activeStep,
  isFinale,
  isMobile,
  userZoom,
  focusIso,
  onSelectMarket,
}: ViettelSvgFallbackProps) {
  const effectiveZoom = Math.max(0.85, Math.min(10, (isMobile ? activeStep.camera.mobileZoom : activeStep.camera.zoom) * userZoom));
  const inv = 1 / Math.max(1, Math.pow(effectiveZoom, 0.8));
  // Proportional label factor: full crisp size at Southeast Asia zoom, shrinks gracefully when zoomed out
  const geoScale = Math.max(0.45, Math.min(1.05, Math.pow(effectiveZoom / 7.2, 0.55))) * inv * 1.15;

  const transformAttr = useMemo(() => {
    const focusXY =
      effectiveZoom <= 1.05
        ? ([WORLD_WIDTH / 2, WORLD_HEIGHT / 2] as [number, number])
        : projectLonLat(activeStep.camera.lon, activeStep.camera.lat);
    const tx = WORLD_WIDTH * 0.5 - focusXY[0] * effectiveZoom;
    const ty = WORLD_HEIGHT * 0.5 - focusXY[1] * effectiveZoom;
    return `translate(${tx.toFixed(2)}, ${ty.toFixed(2)}) scale(${effectiveZoom.toFixed(4)})`;
  }, [activeStep.camera.lon, activeStep.camera.lat, effectiveZoom]);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#B5B5B5]">
      <svg
        width="100%"
        height="100%"
        viewBox={WORLD_VIEWBOX}
        preserveAspectRatio="xMidYMid meet"
        className="block w-full h-full select-none"
        role="img"
        aria-label="Bản đồ tương tác Viettel vươn ra thị trường toàn cầu (phiên bản dự phòng SVG)"
      >
        <g transform={transformAttr}>
          <StaticFallbackBase />

          {ALL_MARKETS.map((market) => {
            const geom = COUNTRY_GEOMETRY_MAP[market.iso_numeric];
            if (!geom) return null;
            const timing = MARKET_TIMING[market.iso_alpha2] || { start: 0.85, end: 0.92 };
            const activated = progress >= timing.start + (timing.end - timing.start) * 0.6 || isFinale;
            if (!activated) return null;
            const isPreLaunch = market.current_status_code === 'LICENSED_PRE_LAUNCH';
            const fill = isPreLaunch ? '#FAD6BE' : '#F36F21';
            return (
              <path
                key={market.iso_alpha2}
                d={geom.d}
                fill={fill}
                stroke={focusIso === market.iso_alpha2 ? '#FFFFFF' : isPreLaunch ? '#F36F21' : '#96400C'}
                strokeWidth={focusIso === market.iso_alpha2 ? 1.2 : 0.45}
                className="vgm-nonscaling cursor-pointer"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectMarket(market);
                }}
              />
            );
          })}

          {/* Dedicated Hoàng Sa & Trường Sa archipelago layer */}
          <g pointerEvents="none">
            {VIETNAM_ARCHIPELAGOS.map((group) => (
              <g key={group.id}>
                {group.islands.map((island) => (
                  <circle
                    key={island.name}
                    cx={island.xy[0]}
                    cy={island.xy[1]}
                    r={Math.max(0.9, island.radius) * inv}
                    fill="#EE0033"
                  />
                ))}
                <text
                  x={group.centerXY[0] + group.labelOffsetXY[0] * geoScale}
                  y={group.centerXY[1] + group.labelOffsetXY[1] * geoScale}
                  fill="#C20029"
                  fontSize={7.8 * geoScale}
                  fontWeight={700}
                  fontFamily="Noto Sans, sans-serif"
                >
                  {group.label}
                </text>
                <text
                  x={group.centerXY[0] + group.labelOffsetXY[0] * geoScale}
                  y={group.centerXY[1] + (group.labelOffsetXY[1] + 9) * geoScale}
                  fill="#242424"
                  fontSize={6.6 * geoScale}
                  fontFamily="Noto Sans, sans-serif"
                >
                  {group.labelSub}
                </text>
              </g>
            ))}
            <text
              x={EAST_SEA_LABEL_XY[0]}
              y={EAST_SEA_LABEL_XY[1]}
              textAnchor="middle"
              fill="#242424"
              fontSize={9 * geoScale}
              fontStyle="italic"
              fontFamily="Noto Serif, serif"
            >
              Biển Đông
            </text>
          </g>

          {/* Symbolic arcs */}
          <g pointerEvents="none">
            {ALL_MARKETS.map((market) => {
              const geom = COUNTRY_GEOMETRY_MAP[market.iso_numeric];
              if (!geom) return null;
              const timing = MARKET_TIMING[market.iso_alpha2] || { start: 0.85, end: 0.92 };
              const drawT = Math.max(0, Math.min(1, (progress - timing.start) / Math.max(0.001, (timing.end - timing.start) * 0.65)));
              if (drawT <= 0.01 && !isFinale) return null;
              const arc = buildSymbolicArcPath(VIETNAM_HUB_XY, geom.centroidXY, market.iso_alpha2);
              const isCurrent = activeStep.market?.iso_alpha2 === market.iso_alpha2 && !isFinale;
              return (
                <g key={`arc-${market.iso_alpha2}`}>
                  <path
                    d={arc.d}
                    fill="none"
                    stroke="#F36F21"
                    strokeWidth={isCurrent ? 2.2 : 1.55}
                    strokeOpacity={isCurrent ? 0.96 : 0.68}
                    strokeLinecap="round"
                    className="vgm-nonscaling"
                  />
                  {isCurrent && (
                    <>
                      <circle cx={geom.centroidXY[0]} cy={geom.centroidXY[1]} r={8 * inv} fill="none" stroke="#F36F21" strokeWidth={0.9} strokeOpacity={0.75} className="vgm-nonscaling" />
                      <circle cx={geom.centroidXY[0]} cy={geom.centroidXY[1]} r={15 * inv} fill="none" stroke="#F36F21" strokeWidth={0.7} strokeOpacity={0.4} className="vgm-nonscaling" />
                    </>
                  )}
                </g>
              );
            })}
          </g>

          {/* Vietnam hub dot + label */}
          <g pointerEvents="none">
            <circle cx={VIETNAM_HUB_XY[0]} cy={VIETNAM_HUB_XY[1]} r={3.6 * inv} fill="#FFFFFF" stroke="#EE0033" strokeWidth={1.2 * inv} />
            <text
              x={VIETNAM_HUB_XY[0] + 6 * geoScale}
              y={VIETNAM_HUB_XY[1] + 2.5 * geoScale}
              fill="#FFFFFF"
              fontSize={9.5 * geoScale}
              fontWeight={700}
              fontFamily="Noto Sans, sans-serif"
            >
              Việt Nam
            </text>
          </g>
        </g>
      </svg>
    </div>
  );
}
