import { Pause, Play, RotateCcw } from 'lucide-react';
import { LAUNCHED_MARKETS, TIMELINE_TICKS } from '../../data/viettelData';

interface TimelineRailProps {
  progress: number;
  currentYear: number;
  launchedCount: number;
  hasPreLaunch: boolean;
  isPlaying: boolean;
  onScrub: (nextProgress: number) => void;
  onTogglePlay: () => void;
  onReplay: () => void;
}

export function TimelineRail({
  progress,
  currentYear,
  launchedCount,
  hasPreLaunch,
  isPlaying,
  onScrub,
  onTogglePlay,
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
        {/* Playback controls — compact, never auto-plays */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Tạm dừng hành trình' : 'Phát hành trình'}
            title={isPlaying ? 'Tạm dừng' : 'Phát'}
            className="w-9 h-9 sm:w-8 sm:h-8 min-w-[36px] min-h-[36px] rounded-full flex items-center justify-center border border-neutral-300/90 text-[#17181A] hover:border-[#EE0033] hover:text-[#EE0033] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#EE0033]"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
          </button>
          <button
            type="button"
            onClick={onReplay}
            aria-label="Xem lại từ đầu"
            title="Xem lại"
            className="w-9 h-9 sm:w-8 sm:h-8 min-w-[36px] min-h-[36px] rounded-full flex items-center justify-center text-[#555961] hover:text-[#EE0033] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#EE0033]"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Horizontal slim timeline rail */}
        <div className="relative flex-1 min-w-0 pt-1 pb-4">
          {/* Base hairline track */}
          <div className="relative h-[2px] w-full bg-neutral-200 rounded-full">
            <div
              className="absolute inset-y-0 left-0 bg-[#EE0033] rounded-full"
              style={{ width: `${fillPercent}%` }}
            />

            {/* Milestone ticks */}
            {TIMELINE_TICKS.map((tick) => {
              const reached = clamped >= tick.progress - 0.015;
              const isMajorMobile =
                tick.year === 2006 ||
                tick.year === 2009 ||
                tick.year === 2012 ||
                tick.year === 2015 ||
                tick.year === 2018 ||
                tick.year === 2026;
              return (
                <button
                  key={tick.year}
                  type="button"
                  onClick={() => onScrub(tick.progress)}
                  title={`${tick.label}: ${tick.tooltip}`}
                  aria-label={`Đi tới năm ${tick.label}`}
                  style={{ left: `${tick.progress * 100}%` }}
                  className={`absolute -translate-x-1/2 -top-[5px] flex flex-col items-center group cursor-pointer focus-visible:outline-2 focus-visible:outline-[#EE0033] rounded ${
                    isMajorMobile ? 'flex' : 'hidden md:flex'
                  }`}
                >
                  <span
                    className={`w-[7px] h-[7px] rounded-full border transition-colors ${
                      reached
                        ? 'bg-[#EE0033] border-white'
                        : 'bg-white border-neutral-400 group-hover:border-[#EE0033]'
                    }`}
                  />
                  <span
                    className={`mt-1.5 text-[10px] sm:text-[10.5px] vgm-tabular whitespace-nowrap transition-colors ${
                      currentYear === tick.year
                        ? 'font-semibold text-[#EE0033]'
                        : reached
                          ? 'text-[#17181A]'
                          : 'text-[#7C828B] group-hover:text-[#17181A]'
                    }`}
                  >
                    {tick.label}
                  </span>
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
            <div className="hidden sm:block text-[10.5px] text-[#B80027] leading-tight">
              +1 đã cấp phép (Dominica)
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
