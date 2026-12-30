import { RotateCcw } from 'lucide-react';
import { LAUNCHED_MARKETS, TIMELINE_TICKS } from '../../data/viettelData';

interface TimelineRailProps {
  progress: number;
  currentYear: number;
  launchedCount: number;
  hasPreLaunch: boolean;
  onScrub: (nextProgress: number) => void;
  onReplay: () => void;
}

export function TimelineRail({
  progress,
  currentYear,
  launchedCount,
  hasPreLaunch,
  onScrub,
  onReplay,
}: TimelineRailProps) {
  const clamped = Math.max(0, Math.min(1, progress));
  const fillPercent = clamped * 100;

  return (
    <div
      className="w-full px-3 sm:px-6 lg:px-8 py-2 bg-[#F4F4F4] border-t border-black/10"
      aria-label="Trục thời gian hành trình mở rộng Viettel"
    >
      <div className="max-w-[1440px] mx-auto flex items-center gap-3 sm:gap-5">
        {/* Replay only (play button removed per editorial spec) */}
        <button
          type="button"
          onClick={onReplay}
          aria-label="Xem lại từ đầu"
          title="Xem lại từ đầu"
          className="w-8 h-8 min-w-[32px] min-h-[32px] shrink-0 rounded-full flex items-center justify-center border border-neutral-300/90 text-[#555961] hover:border-[#EE0033] hover:text-[#EE0033] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#EE0033]"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>

        {/* Horizontal slim timeline rail */}
        <div className="relative flex-1 min-w-0 pt-1 pb-4">
          {/* Base hairline track */}
          <div className="relative h-[2px] w-full bg-neutral-200 rounded-full">
            <div
              className="absolute inset-y-0 left-0 bg-[#F36F21] rounded-full"
              style={{ width: `${fillPercent}%` }}
            />

            {/* Milestone ticks */}
            {TIMELINE_TICKS.map((tick) => {
              const reached = clamped >= tick.progress - 0.015;
              const showLabel = tick.showLabel !== false;
              const isMajorMobile =
                showLabel &&
                (tick.year === 2006 ||
                  tick.year === 2009 ||
                  tick.year === 2012 ||
                  tick.year === 2014 ||
                  tick.year === 2015 ||
                  tick.year === 2018 ||
                  tick.year === 2026);
              return (
                <button
                  key={tick.id ?? tick.year}
                  type="button"
                  onClick={() => onScrub(tick.progress)}
                  title={`${tick.label}: ${tick.tooltip}`}
                  aria-label={showLabel ? `Đi tới năm ${tick.label} - ${tick.tooltip}` : tick.tooltip}
                  style={{ left: `${tick.progress * 100}%` }}
                  className={`absolute -translate-x-1/2 ${
                    showLabel ? '-top-[5px]' : '-top-[3.5px]'
                  } flex-col items-center group cursor-pointer focus-visible:outline-2 focus-visible:outline-[#F36F21] rounded ${
                    isMajorMobile ? 'flex' : 'hidden md:flex'
                  }`}
                >
                  <span
                    className={`${
                      showLabel ? 'w-[7px] h-[7px]' : 'w-[5px] h-[5px]'
                    } rounded-full border transition-colors ${
                      reached
                        ? 'bg-[#F36F21] border-white'
                        : 'bg-white border-neutral-400 group-hover:border-[#F36F21]'
                    }`}
                  />
                  {showLabel && (
                    <span
                      className={`mt-1.5 text-[9.5px] sm:text-[10.5px] vgm-tabular whitespace-nowrap transition-colors ${
                        currentYear === tick.year
                          ? 'font-semibold text-[#D95D14]'
                          : reached
                            ? 'text-[#17181A]'
                            : 'text-[#7C828B] group-hover:text-[#17181A]'
                      }`}
                    >
                      {tick.label}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Native accessible range scrubber overlay */}
          <input
            type="range"
            min={0}
            max={1000}
            step={1}
            value={Math.round(clamped * 1000)}
            onChange={(e) => onScrub(Number(e.target.value) / 1000)}
            aria-label="Kéo để xem diễn biến mở rộng theo thời gian"
            className="vgm-scrubber absolute -top-[10px] inset-x-0 z-10"
          />
        </div>

        {/* Live counter — unboxed typography */}
        <div className="shrink-0 text-right whitespace-nowrap">
          <div className="text-[11px] sm:text-[12px] text-[#555961] vgm-tabular leading-tight">
            <strong className="text-[15px] sm:text-[17px] font-semibold text-[#17181A] vgm-serif">
              {launchedCount}
            </strong>
            <span>/{LAUNCHED_MARKETS.length} đã khai trương</span>
          </div>
          {hasPreLaunch && (
            <div className="hidden sm:block text-[10.5px] text-[#C85310] leading-tight">
              +1 đã cấp phép (Dominica)
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
