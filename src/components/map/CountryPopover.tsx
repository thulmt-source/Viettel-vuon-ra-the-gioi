import { useEffect } from 'react';
import { X, Clock } from 'lucide-react';
import type { MarketRecord } from '../../data/viettelData';
import { formatViDate } from '../../data/viettelData';

interface CountryHoverTipProps {
  market: MarketRecord;
  anchorX: number;
  anchorY: number;
}

/**
 * Whisper-slim non-blocking micro tooltip shown ONLY on hover.
 * Never obscures signal arcs, surrounding countries, or camera motion.
 */
export function CountryHoverTip({ market, anchorX, anchorY }: CountryHoverTipProps) {
  const isPreLaunch = market.current_status_code === 'LICENSED_PRE_LAUNCH';

  const tipW = 196;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 720;

  // Offset neatly away from the centroid marker & clamp inside viewport
  let left = anchorX + 16;
  if (left + tipW > vw - 16) left = anchorX - tipW - 16;
  left = Math.max(12, Math.min(left, vw - tipW - 12));

  let top = anchorY - 46;
  if (top < 52) top = anchorY + 18;
  top = Math.max(52, Math.min(top, vh - 120));

  return (
    <div
      style={{
        position: 'fixed',
        left: `${Math.round(left)}px`,
        top: `${Math.round(top)}px`,
        width: `${tipW}px`,
      }}
      className="z-40 pointer-events-none rounded bg-[#1E1F22]/94 text-white px-2.5 py-1.5 shadow-[0_6px_18px_rgba(0,0,0,0.22)] border border-white/10"
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="vgm-serif text-[13.5px] font-semibold leading-tight truncate">
          {market.country_vi}
        </span>
        <span className="text-[10px] font-semibold text-[#FF5C7C] vgm-tabular shrink-0">
          {market.commercial_launch_date ? market.commercial_launch_date.slice(0, 4) : '2026'}
        </span>
      </div>
      <div className="text-[10.5px] text-white/80 leading-tight mt-0.5 truncate">
        {market.brand_name ? market.brand_name : 'Đã cấp phép · Chưa khai trương'}
        {!isPreLaunch && market.market_rank === 1 ? ' · Số 1 thị phần' : ''}
      </div>
      <div className="text-[9.5px] text-white/55 mt-0.5">Nhấn để xem chi tiết</div>
    </div>
  );
}

interface CountryPopoverProps {
  market: MarketRecord;
  isMobile: boolean;
  onClose: () => void;
}

/**
 * Slim edge-docked editorial detail drawer (only opened on explicit click/tap).
 * Desktop: docked cleanly along right edge so the entire center map & arcs stay visible.
 * Mobile: compact bottom peek drawer (max 38dvh) leaving the map clearly visible above.
 */
export function CountryPopover({ market, isMobile, onClose }: CountryPopoverProps) {
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  const isPreLaunch = market.current_status_code === 'LICENSED_PRE_LAUNCH';

  return (
    <aside
      role="dialog"
      aria-label={`Thông tin chi tiết về ${market.country_vi}`}
      onClick={(e) => e.stopPropagation()}
      className={
        isMobile
          ? 'fixed inset-x-2.5 bottom-[72px] z-50 max-h-[38dvh] rounded-md bg-[#F7F7F7] shadow-[0_10px_30px_rgba(0,0,0,0.2)] border border-black/12 flex flex-col vgm-reveal'
          : 'fixed right-3 top-[52px] bottom-[96px] z-50 w-[280px] max-h-[520px] rounded-md bg-[#F7F7F7] shadow-[0_12px_36px_rgba(0,0,0,0.18)] border border-black/12 flex flex-col vgm-reveal'
      }
    >
      {/* Compact header */}
      <div className="px-3.5 pt-2.5 pb-2 border-b border-black/10 flex items-start justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="text-[10px] text-[#5C5C5C] flex flex-wrap items-center gap-1 leading-tight">
            <span>{market.continent}</span>
            <span aria-hidden="true">·</span>
            <span>{market.subregion}</span>
            {market.market_rank === 1 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-[#EE0033]">Số 1</span>
              </>
            )}
          </div>
          <h3 className="vgm-serif text-[17.5px] leading-tight font-semibold text-[#242424] mt-0.5 truncate">
            {market.country_vi}
          </h3>
          <div className="text-[11.5px] text-[#3A3A3A] mt-0.5 leading-tight">
            {market.brand_name ? (
              <span>
                Thương hiệu: <strong className="font-semibold">{market.brand_name}</strong>
              </span>
            ) : (
              <span className="italic text-[#5C5C5C]">Chưa công bố thương hiệu</span>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng thông tin"
          className="p-1 -mr-1 -mt-0.5 text-[#5C5C5C] hover:text-[#242424] rounded transition-colors cursor-pointer shrink-0 min-w-[30px] min-h-[30px] flex items-center justify-center focus-visible:outline-2 focus-visible:outline-[#EE0033]"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Scrollable compact editorial content */}
      <div className="px-3.5 py-2.5 overflow-y-auto vgm-popover-scroll space-y-2.5 text-[11.5px] leading-[1.45] text-[#2C2C2C]">
        {isPreLaunch && (
          <div className="flex items-start gap-1.5 px-2 py-1.5 rounded bg-[#FCEEF1] text-[#8E001E] text-[10.5px]">
            <Clock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{market.current_status_vi}</span>
          </div>
        )}

        {/* Dates row */}
        <div className="grid grid-cols-2 gap-x-2 gap-y-1.5 pb-2 border-b border-black/8">
          <div>
            <div className="text-[9.5px] text-[#6E6E6E]">Bắt đầu đầu tư</div>
            <div className="font-medium text-[#242424] vgm-tabular">
              {formatViDate(market.investment_start_date)}
            </div>
          </div>
          <div>
            <div className="text-[9.5px] text-[#6E6E6E]">Khai trương mạng</div>
            <div
              className={
                isPreLaunch
                  ? 'font-medium text-[#B80027]'
                  : 'font-semibold text-[#EE0033] vgm-tabular'
              }
            >
              {market.commercial_launch_date
                ? formatViDate(market.commercial_launch_date)
                : 'Chưa khai trương'}
            </div>
          </div>
          {(market.license_date || market.bid_win_date) && (
            <div className="col-span-2">
              <div className="text-[9.5px] text-[#6E6E6E]">
                {market.bid_win_date ? 'Trúng thầu / Cấp phép nhượng quyền' : 'Mốc cấp phép'}
              </div>
              <div className="text-[#242424] vgm-tabular text-[11px]">
                {market.bid_win_date ? (
                  <>
                    Trúng thầu {formatViDate(market.bid_win_date)} · Ký {formatViDate(market.license_date)}
                  </>
                ) : (
                  formatViDate(market.license_date)
                )}
              </div>
            </div>
          )}
        </div>

        {/* Metrics */}
        {(market.metrics.subscribers ||
          market.metrics.market_share_percent !== null ||
          market.metrics.population_coverage_percent !== null) && (
          <div className="pb-2 border-b border-black/8 space-y-1">
            <div className="text-[10px] font-semibold text-[#4E4E4E]">
              Số liệu · <span className="font-normal">{market.metrics.stats_period}</span>
            </div>
            <dl className="space-y-1">
              {market.metrics.subscribers && (
                <div>
                  <dt className="text-[9.5px] text-[#6E6E6E]">Thuê bao</dt>
                  <dd className="text-[#242424] font-medium vgm-tabular">
                    {market.metrics.subscribers}
                  </dd>
                </div>
              )}
              {market.metrics.market_share_percent !== null && (
                <div className="flex items-baseline justify-between gap-2">
                  <dt className="text-[9.5px] text-[#6E6E6E]">Thị phần</dt>
                  <dd className="text-[#242424] font-semibold vgm-tabular">
                    {market.metrics.market_share_percent}%
                  </dd>
                </div>
              )}
              {market.metrics.population_coverage_percent !== null &&
                (typeof market.metrics.population_coverage_percent === 'string' &&
                /hạ tầng/i.test(market.metrics.population_coverage_percent) ? (
                  <div>
                    <dt className="text-[9.5px] text-[#6E6E6E]">Hạ tầng</dt>
                    <dd className="text-[#242424] font-medium vgm-tabular">
                      {market.metrics.population_coverage_percent}
                    </dd>
                  </div>
                ) : (
                  <div className="flex items-baseline justify-between gap-2">
                    <dt className="text-[9.5px] text-[#6E6E6E]">Phủ sóng dân số</dt>
                    <dd className="text-[#242424] font-medium vgm-tabular">
                      {typeof market.metrics.population_coverage_percent === 'number'
                        ? `${market.metrics.population_coverage_percent}%`
                        : market.metrics.population_coverage_percent}
                    </dd>
                  </div>
                ))}
            </dl>
          </div>
        )}

        {/* Achievements */}
        <div className="space-y-1">
          <div className="text-[10px] font-semibold text-[#4E4E4E]">Dấu ấn nổi bật</div>
          <ul className="space-y-1 list-disc pl-3.5 text-[#2C2C2C] text-[11px]">
            {market.key_milestones_and_achievements.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </div>
      </div>
    </aside>
  );
}
