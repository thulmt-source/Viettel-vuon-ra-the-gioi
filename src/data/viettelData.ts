import rawDataset from '../../viettel_verified_data.json';

export interface MarketMetrics {
  subscribers: string | null;
  market_share_percent: number | null;
  population_coverage_percent: number | string | null;
  stats_period: string;
}

export type MarketStatusCode = 'ACTIVE' | 'LICENSED_PRE_LAUNCH';

export interface MarketRecord {
  launch_order?: number;
  sequence_number?: number;
  country_vi: string;
  country_en: string;
  iso_alpha2: string;
  iso_numeric: string;
  continent: string;
  subregion: string;
  brand_name: string | null;
  brand_name_note?: string;
  legal_entity: string;
  investment_start_date: string;
  investment_start_precision: string;
  bid_win_date?: string;
  license_date: string | null;
  commercial_launch_date: string | null;
  commercial_launch_precision?: string;
  current_status_code: MarketStatusCode;
  current_status_vi: string;
  market_rank: number | null;
  metrics: MarketMetrics;
  key_milestones_and_achievements: string[];
}

export interface PortfolioSummary {
  international_expansion_start_year: number;
  total_markets_licensed_or_contracted: number;
  total_markets_commercially_launched: number;
  markets_confirmed_normal_active_operations: number;
  markets_licensed_not_yet_launched: number;
  number_one_market_share_count: number;
  number_one_markets: string[];
  financial_highlights: {
    overseas_revenue_2025_usd_billion: number;
    overseas_revenue_2025_yoy_percent: number;
    viettel_global_net_revenue_2025_vnd_billion: number;
    viettel_global_net_profit_2025_vnd_billion: number;
    overseas_revenue_h1_2026_usd_billion_min: number;
    overseas_revenue_h1_2026_yoy_percent: number;
    capital_recovery_rate_2024_percent: number;
    capital_recovery_rate_2026_percent: number;
    viettel_global_market_cap_aug_2026_usd_billion: number;
  };
}

export interface TimelineEventRecord {
  date: string;
  type: string;
  country_vi: string;
  event: string;
}

/** ISO 3166-1 numeric IDs matching world-atlas/countries-50m.json */
export const ISO_ALPHA2_TO_NUMERIC: Record<string, string> = {
  VN: '704',
  KH: '116',
  LA: '418',
  HT: '332',
  MZ: '508',
  TL: '626',
  CM: '120',
  PE: '604',
  BI: '108',
  TZ: '834',
  MM: '104',
  DO: '214',
};

export const VIETNAM_NUMERIC_ID = '704';

const UNVERIFIED_PATTERN =
  /chưa xác minh|cần kiểm chứng|nguồn được phép|tranh chấp|ngoài danh sách/i;

function stripUnverifiedClause(text: string | null): string | null {
  if (!text) return null;
  let cleaned = text
    .replace(/\([^)]*(?:chưa xác minh|cần kiểm chứng|nguồn được phép|ngoài danh sách)[^)]*\)/gi, '')
    .replace(/\s*-\s*(?:Báo Nhân Dân|VietnamPlus|Báo Điện tử Chính phủ|Viettel Official)/gi, '')
    .replace(
      /\s*\((?:Báo Nhân Dân|VietnamPlus|Viettel Official|tphcm\.chinhphu\.vn|Báo Điện tử Chính phủ)\)/gi,
      '',
    )
    .replace(/\s*\([^)]*chưa gắn năm cụ thể[^)]*\)/gi, '');

  const kept = cleaned
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !UNVERIFIED_PATTERN.test(part));
  if (kept.length === 0) return null;

  cleaned = kept
    .join('; ')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,.;])/g, '$1')
    .replace(/\(\s*\)/g, '')
    .trim();

  return cleaned || null;
}

function cleanStatsPeriod(text: string): string {
  const cleaned = text
    .replace(
      /\s*\([^)]*(?:Báo Nhân Dân|VietnamPlus|Viettel Official|viettel\.com\.vn|chinhphu\.vn)[^)]*\)/gi,
      '',
    )
    .replace(/;\s*54% thị phần chưa gắn năm cụ thể/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return cleaned || text;
}

function sanitizeMarketRecord(
  raw:
    | (typeof rawDataset.markets_ordered_by_commercial_launch)[number]
    | (typeof rawDataset.markets_licensed_not_yet_launched)[number],
  launchOrder?: number,
): MarketRecord {
  const isCameroon = raw.iso_alpha2 === 'CM';

  const baseMilestones = raw.key_milestones_and_achievements
    .filter((item) => !UNVERIFIED_PATTERN.test(item))
    .map((item) =>
      item
        .replace(
          /\s*\((?:Báo Nhân Dân|VietnamPlus|Viettel Official|theo Báo Điện tử Chính phủ)[^)]*\)/gi,
          (match) => {
            const yearMatch = match.match(/\b(19|20)\d{2}\b/);
            return yearMatch ? ` (${yearMatch[0]})` : '';
          },
        )
        .replace(/\s{2,}/g, ' ')
        .trim(),
    )
    .filter(Boolean);

  // Enrich the single Cameroon (Nexttel) entry with verified user-provided details without duplicating milestones
  const milestones = isCameroon
    ? [
        'Tháng 09/2014: Chính thức khai trương cung cấp dịch vụ mạng di động Nexttel tại Cameroon.',
        'Nhà mạng đầu tiên cung cấp dịch vụ 3G tại Cameroon.',
        'Nhà mạng số 1 tại Cameroon về hạ tầng với 2.000 trạm phát sóng BTS và 8.000 km cáp quang.',
        ...baseMilestones.filter(
          (line) =>
            !/khai trương mạng di động nexttel/i.test(line) &&
            !/3g/i.test(line) &&
            !/2\.000 trạm|8\.000 km/i.test(line),
        ),
      ]
    : baseMilestones;

  return {
    launch_order: launchOrder,
    sequence_number: 'sequence_number' in raw ? raw.sequence_number : undefined,
    country_vi: raw.country_vi,
    country_en: raw.country_en,
    iso_alpha2: raw.iso_alpha2,
    iso_numeric: ISO_ALPHA2_TO_NUMERIC[raw.iso_alpha2] || '',
    continent: raw.continent,
    subregion: raw.subregion,
    brand_name: raw.brand_name,
    brand_name_note: 'brand_name_note' in raw ? raw.brand_name_note : undefined,
    legal_entity: raw.legal_entity,
    investment_start_date: raw.investment_start_date,
    investment_start_precision: raw.investment_start_precision,
    bid_win_date: 'bid_win_date' in raw ? raw.bid_win_date : undefined,
    license_date: raw.license_date,
    commercial_launch_date: raw.commercial_launch_date,
    commercial_launch_precision:
      'commercial_launch_precision' in raw ? raw.commercial_launch_precision : undefined,
    current_status_code:
      raw.current_status_code === 'LICENSED_PRE_LAUNCH' ? 'LICENSED_PRE_LAUNCH' : 'ACTIVE',
    current_status_vi:
      raw.current_status_code === 'LICENSED_PRE_LAUNCH'
        ? raw.current_status_vi
        : 'Đang hoạt động',
    market_rank: raw.market_rank,
    metrics: {
      subscribers: stripUnverifiedClause(raw.metrics.subscribers),
      market_share_percent: raw.metrics.market_share_percent,
      population_coverage_percent: isCameroon
        ? 'Số 1 hạ tầng (2.000 BTS · 8.000 km cáp quang)'
        : raw.metrics.population_coverage_percent,
      stats_period: cleanStatsPeriod(raw.metrics.stats_period),
    },
    key_milestones_and_achievements: milestones,
  };
}

/**
 * Commercially launched markets (10), strictly ordered by launch date.
 * Cameroon (Nexttel) is enriched once in-place without duplicates.
 */
export const LAUNCHED_MARKETS: MarketRecord[] = rawDataset.markets_ordered_by_commercial_launch.map(
  (m, idx) => sanitizeMarketRecord(m, idx + 1),
);

/** Verified licensed markets not yet commercially launched (1: Dominica). */
export const PRE_LAUNCH_MARKETS: MarketRecord[] =
  rawDataset.markets_licensed_not_yet_launched.map((m) => sanitizeMarketRecord(m));

export const ALL_MARKETS: MarketRecord[] = [...LAUNCHED_MARKETS, ...PRE_LAUNCH_MARKETS];

export const MARKETS_BY_NUMERIC_ID: Record<string, MarketRecord> = ALL_MARKETS.reduce<
  Record<string, MarketRecord>
>((acc, m) => {
  if (m.iso_numeric) acc[m.iso_numeric] = m;
  return acc;
}, {});

const rawSummary = rawDataset.portfolio_summary;
export const PORTFOLIO_SUMMARY: PortfolioSummary = {
  international_expansion_start_year: rawSummary.international_expansion_start_year,
  total_markets_licensed_or_contracted: ALL_MARKETS.length,
  total_markets_commercially_launched: LAUNCHED_MARKETS.length,
  markets_confirmed_normal_active_operations: LAUNCHED_MARKETS.length,
  markets_licensed_not_yet_launched: PRE_LAUNCH_MARKETS.length,
  number_one_market_share_count: LAUNCHED_MARKETS.filter((m) => m.market_rank === 1).length,
  number_one_markets: rawSummary.number_one_markets,
  financial_highlights: rawSummary.financial_highlights,
};

export const DATASET_COMPILED_DATE: string = rawDataset.compiled_date;

export const TIMELINE_EVENTS: TimelineEventRecord[] = (
  rawDataset.timeline as TimelineEventRecord[]
).filter((ev) => !UNVERIFIED_PATTERN.test(ev.event));

export function formatViDate(dateStr: string | null | undefined): string {
  if (!dateStr) return 'Chưa công bố';
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  if (parts.length === 2) {
    return `Tháng ${Number(parts[1])}/${parts[0]}`;
  }
  return parts[0];
}

export function extractYear(dateStr: string | null | undefined): number {
  if (!dateStr) return 2026;
  const y = Number(dateStr.slice(0, 4));
  return Number.isFinite(y) ? y : 2026;
}

export interface CameraTarget {
  /** Longitude, latitude in degrees (used as fallback/hint; 3D view frames tightly via dynamic bbox) */
  lon: number;
  lat: number;
  /** Zoom scale factor relative to full-world fit (1 = full world) */
  zoom: number;
  /** Mobile portrait zoom override */
  mobileZoom: number;
  /** Subtle 2.5D tilt angle in degrees */
  tilt: number;
}

export interface StoryStep {
  id: string;
  start: number;
  end: number;
  yearLabel: string;
  yearNum: number;
  phase: 'intro' | 'market' | 'prelaunch' | 'finale';
  title: string;
  subtitle: string;
  description: string;
  market?: MarketRecord;
  launchedCount: number;
  hasPreLaunch: boolean;
  camera: CameraTarget;
}

const byIso = (iso: string): MarketRecord =>
  ALL_MARKETS.find((m) => m.iso_alpha2 === iso) as MarketRecord;

/**
 * Scroll chapters ordered strictly by official commercial launch date (10 launched + 1 pre-launch).
 * Dynamic bounding-box framing in ThreeExtrudedMap ensures BOTH Vietnam and the destination
 * (plus the full 3D signal arc) are always framed tightly with minimal unused map area.
 */
export const STORY_STEPS: StoryStep[] = [
  {
    id: 'intro-vietnam',
    start: 0.0,
    end: 0.085,
    yearLabel: '2006',
    yearNum: 2006,
    phase: 'intro',
    title: 'Viettel vươn ra thị trường toàn cầu',
    subtitle: 'Từ Việt Nam kết nối thế giới',
    description:
      'Khởi đầu hành trình đầu tư viễn thông ra nước ngoài từ năm 2006 tại Campuchia, mạng lưới do Viettel phát triển dần mở rộng từ Đông Nam Á sang châu Mỹ và châu Phi.',
    launchedCount: 0,
    hasPreLaunch: false,
    camera: { lon: 108.8, lat: 15.2, zoom: 7.4, mobileZoom: 4.7, tilt: 12.5 },
  },
  {
    id: 'KH',
    start: 0.085,
    end: 0.16,
    yearLabel: '2009',
    yearNum: 2009,
    phase: 'market',
    title: 'Campuchia',
    subtitle: 'Metfone · Khai trương 19/02/2009',
    description: byIso('KH').key_milestones_and_achievements[1],
    market: byIso('KH'),
    launchedCount: 1,
    hasPreLaunch: false,
    camera: { lon: 107.2, lat: 15.8, zoom: 6.4, mobileZoom: 4.1, tilt: 12.5 },
  },
  {
    id: 'LA',
    start: 0.16,
    end: 0.235,
    yearLabel: '2009',
    yearNum: 2009,
    phase: 'market',
    title: 'Lào',
    subtitle: 'Unitel · Khai trương 16/10/2009',
    description: byIso('LA').key_milestones_and_achievements[1],
    market: byIso('LA'),
    launchedCount: 2,
    hasPreLaunch: false,
    camera: { lon: 105.8, lat: 18.0, zoom: 6.2, mobileZoom: 3.9, tilt: 12.5 },
  },
  {
    id: 'HT',
    start: 0.235,
    end: 0.315,
    yearLabel: '2011',
    yearNum: 2011,
    phase: 'market',
    title: 'Haiti',
    subtitle: 'Natcom · Khai trương 07/09/2011',
    description: byIso('HT').key_milestones_and_achievements[0],
    market: byIso('HT'),
    launchedCount: 3,
    hasPreLaunch: false,
    camera: { lon: 17.0, lat: 16.0, zoom: 1.9, mobileZoom: 1.38, tilt: 12.5 },
  },
  {
    id: 'MZ',
    start: 0.315,
    end: 0.39,
    yearLabel: '2012',
    yearNum: 2012,
    phase: 'market',
    title: 'Mozambique',
    subtitle: 'Movitel · Khai trương 15/05/2012',
    description: byIso('MZ').key_milestones_and_achievements[2],
    market: byIso('MZ'),
    launchedCount: 4,
    hasPreLaunch: false,
    camera: { lon: 71.0, lat: 0.0, zoom: 2.65, mobileZoom: 1.75, tilt: 12.5 },
  },
  {
    id: 'TL',
    start: 0.39,
    end: 0.465,
    yearLabel: '2013',
    yearNum: 2013,
    phase: 'market',
    title: 'Timor-Leste',
    subtitle: 'Telemor · Khai trương 10/07/2013',
    description: byIso('TL').key_milestones_and_achievements[1],
    market: byIso('TL'),
    launchedCount: 5,
    hasPreLaunch: false,
    camera: { lon: 113.5, lat: 6.2, zoom: 3.6, mobileZoom: 2.4, tilt: 12.5 },
  },
  {
    id: 'CM',
    start: 0.465,
    end: 0.545,
    yearLabel: '2014',
    yearNum: 2014,
    phase: 'market',
    title: 'Cameroon',
    subtitle: 'Nexttel · Khai trương tháng 9/2014',
    description:
      'Nhà mạng đầu tiên cung cấp dịch vụ 3G và số 1 về hạ tầng tại Cameroon với 2.000 trạm phát sóng BTS và 8.000 km cáp quang.',
    market: byIso('CM'),
    launchedCount: 6,
    hasPreLaunch: false,
    camera: { lon: 59.0, lat: 10.5, zoom: 2.75, mobileZoom: 1.85, tilt: 12.5 },
  },
  {
    id: 'PE',
    start: 0.545,
    end: 0.625,
    yearLabel: '2014',
    yearNum: 2014,
    phase: 'market',
    title: 'Peru',
    subtitle: 'Bitel · Khai trương 15/10/2014',
    description: byIso('PE').key_milestones_and_achievements[1],
    market: byIso('PE'),
    launchedCount: 7,
    hasPreLaunch: false,
    camera: { lon: 14.0, lat: 1.0, zoom: 1.88, mobileZoom: 1.36, tilt: 12.5 },
  },
  {
    id: 'BI',
    start: 0.625,
    end: 0.695,
    yearLabel: '2015',
    yearNum: 2015,
    phase: 'market',
    title: 'Burundi',
    subtitle: 'Lumitel · Khai trương tháng 3/2015',
    description: byIso('BI').key_milestones_and_achievements[3],
    market: byIso('BI'),
    launchedCount: 8,
    hasPreLaunch: false,
    camera: { lon: 68.0, lat: 8.0, zoom: 3.1, mobileZoom: 2.05, tilt: 12.5 },
  },
  {
    id: 'TZ',
    start: 0.695,
    end: 0.765,
    yearLabel: '2015',
    yearNum: 2015,
    phase: 'market',
    title: 'Tanzania',
    subtitle: 'Halotel · Khai trương tháng 10/2015',
    description: byIso('TZ').key_milestones_and_achievements[2],
    market: byIso('TZ'),
    launchedCount: 9,
    hasPreLaunch: false,
    camera: { lon: 70.0, lat: 6.0, zoom: 3.0, mobileZoom: 2.0, tilt: 12.5 },
  },
  {
    id: 'MM',
    start: 0.765,
    end: 0.84,
    yearLabel: '2018',
    yearNum: 2018,
    phase: 'market',
    title: 'Myanmar',
    subtitle: 'Mytel · Khai trương 09/06/2018',
    description: byIso('MM').key_milestones_and_achievements[1],
    market: byIso('MM'),
    launchedCount: 10,
    hasPreLaunch: false,
    camera: { lon: 102.0, lat: 18.0, zoom: 4.9, mobileZoom: 3.0, tilt: 12.5 },
  },
  {
    id: 'DO',
    start: 0.84,
    end: 0.915,
    yearLabel: '2026',
    yearNum: 2026,
    phase: 'prelaunch',
    title: 'Cộng hòa Dominica',
    subtitle: 'Đã cấp phép · Chưa khai trương thương mại',
    description: byIso('DO').key_milestones_and_achievements[0],
    market: byIso('DO'),
    launchedCount: 10,
    hasPreLaunch: true,
    camera: { lon: 18.0, lat: 12.0, zoom: 1.88, mobileZoom: 1.38, tilt: 12.5 },
  },
  {
    id: 'finale-world',
    start: 0.915,
    end: 1.0,
    yearLabel: '2026',
    yearNum: 2026,
    phase: 'finale',
    title: 'Khu vực phủ sóng viễn thông',
    subtitle: '10 thị trường đã khai trương · 1 đã cấp phép chưa khai trương',
    description:
      'Duy trì vị trí số 1 thị phần tại 7/10 thị trường đã khai trương. Doanh thu khối nước ngoài năm 2025 đạt 3,34 tỷ USD; tỷ lệ thu hồi vốn đạt 92% (2026).',
    launchedCount: 10,
    hasPreLaunch: true,
    camera: { lon: 23.0, lat: -2.0, zoom: 1.98, mobileZoom: 1.5, tilt: 12.5 },
  },
];

/** Single source of truth for arc/market chapter timing across 3D and SVG fallback renderers */
export const MARKET_TIMING: Record<string, { start: number; end: number }> = STORY_STEPS.reduce<
  Record<string, { start: number; end: number }>
>((acc, step) => {
  if (step.market) {
    acc[step.market.iso_alpha2] = { start: step.start, end: step.end };
  }
  return acc;
}, {});

export interface TimelineTick {
  id?: string;
  year: number;
  label: string;
  progress: number;
  launchedCount: number;
  tooltip: string;
  showLabel?: boolean;
}

export const TIMELINE_TICKS: TimelineTick[] = [
  { year: 2006, label: '2006', progress: 0.02, launchedCount: 0, tooltip: 'Khởi đầu đầu tư quốc tế (Campuchia)' },
  { year: 2009, label: '2009', progress: 0.21, launchedCount: 2, tooltip: 'Khai trương Metfone (Campuchia) & Unitel (Lào)' },
  { year: 2011, label: '2011', progress: 0.29, launchedCount: 3, tooltip: 'Khai trương Natcom (Haiti)' },
  { year: 2012, label: '2012', progress: 0.365, launchedCount: 4, tooltip: 'Khai trương Movitel (Mozambique)' },
  { year: 2013, label: '2013', progress: 0.44, launchedCount: 5, tooltip: 'Khai trương Telemor (Timor-Leste)' },
  {
    id: '2014-CM',
    year: 2014,
    label: '2014',
    progress: 0.51,
    launchedCount: 6,
    tooltip: 'Tháng 9/2014: Khai trương Nexttel (Cameroon)',
  },
  {
    id: '2014-PE',
    year: 2014,
    label: '10/2014',
    progress: 0.59,
    launchedCount: 7,
    tooltip: '15/10/2014: Khai trương Bitel (Peru)',
    showLabel: false,
  },
  { year: 2015, label: '2015', progress: 0.72, launchedCount: 9, tooltip: 'Khai trương Lumitel (Burundi) & Halotel (Tanzania)' },
  { year: 2018, label: '2018', progress: 0.825, launchedCount: 10, tooltip: 'Khai trương Mytel (Myanmar)' },
  { year: 2026, label: '2026', progress: 0.985, launchedCount: 10, tooltip: 'Cấp phép Cộng hòa Dominica · Khu vực phủ sóng 10+1' },
];
