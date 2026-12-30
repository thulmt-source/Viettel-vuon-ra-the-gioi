import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minus, Plus } from 'lucide-react';
import {
  LAUNCHED_MARKETS,
  PORTFOLIO_SUMMARY,
  PRE_LAUNCH_MARKETS,
  STORY_STEPS,
  formatViDate,
  type MarketRecord,
  type StoryStep,
} from '../../data/viettelData';
import { ThreeExtrudedMap } from './ThreeExtrudedMap';
import { ViettelSvgFallback } from './ViettelSvgFallback';
import { CountryHoverTip, CountryPopover } from './CountryPopover';
import { TimelineRail } from './TimelineRail';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

function getActiveStep(progress: number): { step: StoryStep; index: number } {
  const p = clamp01(progress);
  for (let i = 0; i < STORY_STEPS.length; i++) {
    const s = STORY_STEPS[i];
    if (p >= s.start && (p < s.end || i === STORY_STEPS.length - 1)) {
      return { step: s, index: i };
    }
  }
  return { step: STORY_STEPS[0], index: 0 };
}

export function ViettelGlobalMap() {
  const sectionRef = useRef<HTMLDivElement>(null);
  const leaveTimerRef = useRef<number | null>(null);
  const playRafRef = useRef<number | null>(null);
  const progressRef = useRef(0);
  const lastResetProgressRef = useRef(0);
  const isProgrammaticScrollRef = useRef(false);

  const [progress, setProgress] = useState(0);
  const [isMobile, setIsMobile] = useState(
    typeof window !== 'undefined' ? window.innerWidth < 768 : false,
  );
  const [reducedMotion, setReducedMotion] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [webglFailed, setWebglFailed] = useState(false);
  const [hoveredMarket, setHoveredMarket] = useState<MarketRecord | null>(null);
  const [pinnedMarket, setPinnedMarket] = useState<MarketRecord | null>(null);
  const [popoverAnchor, setPopoverAnchor] = useState({ x: 0, y: 0 });

  const [userZoom, setUserZoom] = useState(1);
  const [userPan, setUserPan] = useState({ x: 0, y: 0 });

  useEffect(() => {
    progressRef.current = progress;
  }, [progress]);

  // Responsive & reduced motion listeners
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const rm = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => {
      setIsMobile(mq.matches);
      setReducedMotion(rm.matches);
    };
    sync();
    mq.addEventListener('change', sync);
    rm.addEventListener('change', sync);
    return () => {
      mq.removeEventListener('change', sync);
      rm.removeEventListener('change', sync);
    };
  }, []);

  // Bidirectional scroll-driven progress (zero auto-play)
  useEffect(() => {
    let rafId = 0;
    const updateFromScroll = () => {
      rafId = 0;
      if (isProgrammaticScrollRef.current) return;
      const sec = sectionRef.current;
      if (!sec) return;
      const scrollable = sec.offsetHeight - window.innerHeight;
      if (scrollable <= 0) return;
      const rect = sec.getBoundingClientRect();
      const next = clamp01(-rect.top / scrollable);
      if (Math.abs(next - progressRef.current) > 0.0005) {
        if (Math.abs(next - lastResetProgressRef.current) > 0.03) {
          lastResetProgressRef.current = next;
          setUserZoom(1);
          setUserPan({ x: 0, y: 0 });
          setPinnedMarket(null);
          setHoveredMarket(null);
        }
        setProgress(next);
      }
    };

    const onScroll = () => {
      if (isPlaying) setIsPlaying(false);
      if (!rafId) rafId = window.requestAnimationFrame(updateFromScroll);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    updateFromScroll();
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [isPlaying]);

  const scrollToProgress = useCallback((target: number, smooth = false) => {
    const p = clamp01(target);
    lastResetProgressRef.current = p;
    setUserZoom(1);
    setUserPan({ x: 0, y: 0 });
    setProgress(p);
    const sec = sectionRef.current;
    if (!sec) return;
    const scrollable = sec.offsetHeight - window.innerHeight;
    if (scrollable <= 0) return;
    const top = sec.offsetTop + p * scrollable;
    isProgrammaticScrollRef.current = true;
    window.scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' });
    window.setTimeout(
      () => {
        isProgrammaticScrollRef.current = false;
      },
      smooth ? 420 : 40,
    );
  }, []);

  // Optional Play/Pause (only starts when user clicks Play)
  useEffect(() => {
    if (!isPlaying) {
      if (playRafRef.current !== null) cancelAnimationFrame(playRafRef.current);
      return;
    }
    let last = performance.now();
    let current = progressRef.current >= 0.995 ? 0 : progressRef.current;
    if (progressRef.current >= 0.995) scrollToProgress(0, false);

    const durationMs = 26000;
    const step = (now: number) => {
      const dt = Math.min(80, now - last);
      last = now;
      current = Math.min(1, current + dt / durationMs);
      scrollToProgress(current, false);
      if (current >= 1) {
        setIsPlaying(false);
        return;
      }
      playRafRef.current = window.requestAnimationFrame(step);
    };
    playRafRef.current = window.requestAnimationFrame(step);
    return () => {
      if (playRafRef.current !== null) cancelAnimationFrame(playRafRef.current);
    };
  }, [isPlaying, scrollToProgress]);

  const handleTogglePlay = useCallback(() => setIsPlaying((prev) => !prev), []);

  const handleReplay = useCallback(() => {
    setIsPlaying(false);
    setPinnedMarket(null);
    setHoveredMarket(null);
    scrollToProgress(0, true);
  }, [scrollToProgress]);

  const handleScrub = useCallback(
    (nextProgress: number) => {
      setIsPlaying(false);
      scrollToProgress(nextProgress, false);
    },
    [scrollToProgress],
  );

  const handleZoomIn = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    setUserZoom((z) => clamp(Number((z * 1.3).toFixed(3)), 0.85, 3.2));
  }, []);

  const handleZoomOut = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    setUserZoom((z) => clamp(Number((z / 1.3).toFixed(3)), 0.85, 3.2));
  }, []);

  const handleResetView = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    setUserZoom(1);
    setUserPan({ x: 0, y: 0 });
  }, []);

  const clearLeaveTimer = useCallback(() => {
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
  }, []);

  const handleHoverMarket = useCallback(
    (market: MarketRecord | null) => {
      if (isMobile) return;
      clearLeaveTimer();
      if (market) {
        setHoveredMarket(market);
      } else {
        leaveTimerRef.current = window.setTimeout(() => setHoveredMarket(null), 220);
      }
    },
    [isMobile, clearLeaveTimer],
  );

  const handleClickMarket = useCallback(
    (market: MarketRecord, screenX?: number, screenY?: number) => {
      clearLeaveTimer();
      if (typeof screenX === 'number' && typeof screenY === 'number') {
        setPopoverAnchor({ x: screenX, y: screenY });
      }
      if (isMobile) {
        setPinnedMarket((prev) => (prev?.iso_alpha2 === market.iso_alpha2 ? null : market));
      } else {
        setHoveredMarket(market);
        setPinnedMarket((prev) => (prev?.iso_alpha2 === market.iso_alpha2 ? null : market));
      }
    },
    [isMobile, clearLeaveTimer],
  );

  const handleWebGLUnavailable = useCallback(() => setWebglFailed(true), []);

  const { step: activeStep } = useMemo(() => getActiveStep(progress), [progress]);
  const isFinale = progress >= 0.915;
  const focusIso = (pinnedMarket ?? hoveredMarket)?.iso_alpha2 ?? null;
  const hasManualView =
    Math.abs(userZoom - 1) > 0.01 || Math.abs(userPan.x) > 0.2 || Math.abs(userPan.y) > 0.2;

  return (
    <div
      id="viettel-global-map"
      ref={sectionRef}
      className="relative w-full"
      style={{ height: isMobile ? '740vh' : '880vh' }}
    >
      {/* Continuous sticky editorial stage */}
      <div
        onClick={() => {
          setPinnedMarket(null);
          if (isMobile) setHoveredMarket(null);
        }}
        className="sticky top-0 w-full h-[100dvh] overflow-hidden flex flex-col justify-between bg-[#B5B5B5]"
      >
        {/* Minimal clean single-line editorial header */}
        <header className="relative z-30 w-full px-4 sm:px-6 lg:px-8 py-2.5 flex items-center justify-between gap-4 shrink-0 bg-[#B5B5B5]/90 border-b border-black/8">
          <div className="flex items-center gap-2 text-[11.5px] sm:text-[12px] text-[#242424] whitespace-nowrap min-w-0">
            <span className="vgm-serif font-bold text-[#1A1A1A] tracking-tight text-[13.5px] sm:text-[14.5px]">
              Báo Nhân Dân
            </span>
            <span aria-hidden="true" className="opacity-50">
              ·
            </span>
            <span className="truncate font-medium">E-magazine</span>
            <span aria-hidden="true" className="hidden sm:inline opacity-50">
              ·
            </span>
            <span className="hidden sm:inline text-[#2E2E2E]">Từ Việt Nam kết nối thế giới</span>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              scrollToProgress(0.96, true);
            }}
            className="text-[11.5px] sm:text-[12px] font-semibold text-[#242424] hover:text-[#EE0033] transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b border-[#242424]/50 hover:border-[#EE0033] pb-0.5 focus-visible:outline-2 focus-visible:outline-[#EE0033]"
          >
            {isFinale ? 'Khu vực phủ sóng' : 'Xem vùng phủ sóng'}
          </button>
        </header>

        {/* Main map viewport (occupies maximum screen area!) */}
        <div className="relative flex-1 min-h-0 w-full flex flex-col bg-[#B5B5B5]">
          {/* Mobile compact narrative card stacked cleanly ABOVE the 3D map */}
          {isMobile && (
            <div className="relative z-20 px-3 pt-2 pb-1.5 shrink-0 bg-[#B5B5B5]">
              <div
                key={`mob-${activeStep.id}`}
                className="vgm-reveal bg-[#F5F5F5] border border-black/10 shadow-[0_4px_14px_rgba(0,0,0,0.08)] rounded-md px-3 py-2"
              >
                <div className="flex items-baseline gap-2">
                  <span className="vgm-serif vgm-tabular text-[26px] leading-none font-bold text-[#EE0033]">
                    {activeStep.yearLabel}
                  </span>
                  {activeStep.phase === 'market' && activeStep.market && (
                    <span className="text-[10.5px] text-[#4E4E4E] vgm-tabular">
                      Thị trường {activeStep.market.launch_order}/{LAUNCHED_MARKETS.length}
                    </span>
                  )}
                  {activeStep.phase === 'prelaunch' && (
                    <span className="text-[10.5px] text-[#B00026]">
                      Đã cấp phép · Chưa khai trương
                    </span>
                  )}
                </div>
                <h1 className="vgm-serif text-[17px] leading-[1.18] font-semibold text-[#242424] mt-0.5">
                  {activeStep.title}
                </h1>
                <div className="text-[11px] font-medium text-[#3A3A3A] mt-0.5">
                  {activeStep.subtitle}
                </div>
                <p className="text-[11px] leading-[1.4] text-[#4E4E4E] mt-1 line-clamp-2">
                  {activeStep.description}
                </p>
                {activeStep.market && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleClickMarket(activeStep.market!);
                    }}
                    className="mt-1 text-[11px] font-semibold text-[#EE0033] border-b border-[#EE0033]/60 pb-0.5 cursor-pointer"
                  >
                    Xem số liệu
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Full-bleed WebGL Minimal 3D Extruded Map (with automatic SVG fallback) */}
          <div className="relative flex-1 min-h-0 w-full overflow-hidden">
            {webglFailed ? (
              <ViettelSvgFallback
                progress={progress}
                activeStep={activeStep}
                isFinale={isFinale}
                isMobile={isMobile}
                userZoom={userZoom}
                focusIso={focusIso}
                onSelectMarket={(m) => handleClickMarket(m)}
              />
            ) : (
              <ThreeExtrudedMap
                progress={progress}
                activeStep={activeStep}
                isFinale={isFinale}
                isMobile={isMobile}
                reducedMotion={reducedMotion}
                userZoom={userZoom}
                userPan={userPan}
                focusIso={focusIso}
                onUserPanChange={setUserPan}
                onUserZoomChange={setUserZoom}
                onHoverMarket={handleHoverMarket}
                onClickMarket={handleClickMarket}
                onPopoverAnchorUpdate={setPopoverAnchor}
                onWebGLUnavailable={handleWebGLUnavailable}
              />
            )}

            {/* Discreet Zoom/Pan controls (top-right corner, solid surface over WebGL) */}
            <div
              className="absolute top-3 right-3 z-20 flex flex-col gap-1"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={handleZoomIn}
                aria-label="Phóng to bản đồ"
                title="Phóng to (hoặc Ctrl + cuộn chuột)"
                className="w-8 h-8 rounded bg-[#F5F5F5]/95 border border-black/15 text-[#242424] hover:text-[#EE0033] hover:border-[#EE0033] flex items-center justify-center shadow-sm transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#EE0033]"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleZoomOut}
                aria-label="Thu nhỏ bản đồ"
                title="Thu nhỏ"
                className="w-8 h-8 rounded bg-[#F5F5F5]/95 border border-black/15 text-[#242424] hover:text-[#EE0033] hover:border-[#EE0033] flex items-center justify-center shadow-sm transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#EE0033]"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              {hasManualView && (
                <button
                  type="button"
                  onClick={handleResetView}
                  aria-label="Khôi phục khung nhìn mặc định"
                  title="Khôi phục khung nhìn"
                  className="w-8 h-8 rounded bg-[#F5F5F5]/95 border border-[#EE0033]/55 text-[#EE0033] hover:bg-[#FEF2F4] flex items-center justify-center shadow-sm transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#EE0033]"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Compact Desktop Narrative Card (unobtrusive footprint so arcs & map dominate) */}
            {!isMobile && (
              <div className="absolute bottom-3.5 left-3.5 right-3.5 z-20 pointer-events-none flex items-end justify-between gap-4">
                <div
                  key={`desk-${activeStep.id}`}
                  className="vgm-reveal pointer-events-auto bg-[#F5F5F5]/95 border border-black/10 shadow-[0_6px_20px_rgba(0,0,0,0.1)] rounded-md px-3.5 py-2.5 max-w-[272px]"
                >
                  <div className="flex items-baseline gap-2">
                    <span className="vgm-serif vgm-tabular text-[30px] leading-none font-bold text-[#EE0033]">
                      {activeStep.yearLabel}
                    </span>
                    {activeStep.phase === 'market' && activeStep.market && (
                      <span className="text-[10.5px] text-[#4E4E4E] vgm-tabular">
                        Thị trường {activeStep.market.launch_order}/{LAUNCHED_MARKETS.length}
                      </span>
                    )}
                    {activeStep.phase === 'prelaunch' && (
                      <span className="text-[10.5px] text-[#B00026]">
                        Đã cấp phép · Chưa khai trương
                      </span>
                    )}
                  </div>

                  <h1
                    className="vgm-serif text-[18px] leading-[1.18] font-semibold text-[#242424] mt-0.5"
                    style={{ textWrap: 'balance' }}
                  >
                    {activeStep.title}
                  </h1>

                  <div className="text-[11px] font-medium text-[#343434] mt-0.5">
                    {activeStep.subtitle}
                  </div>

                  <p className="text-[11px] leading-[1.42] text-[#4A4A4A] mt-1 line-clamp-3">
                    {activeStep.description}
                  </p>

                  {activeStep.market && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleClickMarket(activeStep.market!);
                      }}
                      className="mt-1.5 text-[11px] font-semibold text-[#EE0033] hover:text-[#B00026] transition-colors border-b border-[#EE0033]/55 hover:border-[#EE0033] pb-0.5 cursor-pointer"
                    >
                      {pinnedMarket?.iso_alpha2 === activeStep.market.iso_alpha2
                        ? 'Đang mở chi tiết'
                        : 'Xem số liệu'}
                    </button>
                  )}

                  {activeStep.phase === 'intro' && (
                    <div className="mt-1.5 flex items-center gap-2 text-[10.5px] text-[#4A4A4A]">
                      <span
                        className="inline-block w-[2px] h-3 bg-[#EE0033] vgm-scroll-cue"
                        aria-hidden="true"
                      />
                      <span>Cuộn xuống để bắt đầu hành trình</span>
                    </div>
                  )}

                  {(isFinale || activeStep.phase === 'prelaunch') && (
                    <div className="mt-2 pt-1.5 border-t border-black/10 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[9.5px] text-[#4A4A4A]">
                      <span className="inline-flex items-center gap-1">
                        <span className="w-2 h-2 rounded-[2px] bg-[#EE0033]" aria-hidden="true" />
                        Đang hoạt động ({LAUNCHED_MARKETS.length})
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span
                          className="w-2 h-2 rounded-[2px] bg-[#F2CCD5] border border-[#EE0033]"
                          aria-hidden="true"
                        />
                        Chưa khai trương ({PRE_LAUNCH_MARKETS.length})
                      </span>
                    </div>
                  )}
                </div>

                {/* Compact finale KPI panel — sourced strictly from PORTFOLIO_SUMMARY */}
                {isFinale && (
                  <div className="flex flex-col items-end text-right pointer-events-none vgm-reveal bg-[#F5F5F5] border border-black/10 rounded-md px-4 py-2.5 shadow-[0_8px_24px_rgba(0,0,0,0.12)]">
                    <div className="text-[10.5px] text-[#4E4E4E]">Số liệu tổng hợp</div>
                    <div className="mt-1 flex items-baseline gap-5 vgm-tabular">
                      <div>
                        <div className="vgm-serif text-[21px] font-bold text-[#242424] leading-none">
                          {PORTFOLIO_SUMMARY.number_one_market_share_count}/{LAUNCHED_MARKETS.length}
                        </div>
                        <div className="text-[10px] text-[#4E4E4E] mt-0.5">Thị trường số 1</div>
                      </div>
                      <div>
                        <div className="vgm-serif text-[21px] font-bold text-[#242424] leading-none">
                          {String(
                            PORTFOLIO_SUMMARY.financial_highlights.overseas_revenue_2025_usd_billion,
                          ).replace('.', ',')}{' '}
                          tỷ
                        </div>
                        <div className="text-[10px] text-[#4E4E4E] mt-0.5">USD doanh thu (2025)</div>
                      </div>
                      <div>
                        <div className="vgm-serif text-[21px] font-bold text-[#242424] leading-none">
                          {PORTFOLIO_SUMMARY.financial_highlights.capital_recovery_rate_2026_percent}%
                        </div>
                        <div className="text-[10px] text-[#4E4E4E] mt-0.5">Thu hồi vốn (2026)</div>
                      </div>
                    </div>
                    <div className="mt-1.5 text-[10px] text-[#5C5C5C]">
                      Rê chuột hoặc nhấn vào từng quốc gia để xem chi tiết
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Mobile compact legend row under the map */}
          {isMobile && (
            <div className="py-1 px-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 text-[10px] text-[#242424] bg-[#B5B5B5] shrink-0">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-[2px] bg-[#EE0033]" aria-hidden="true" />
                Đang hoạt động ({LAUNCHED_MARKETS.length})
              </span>
              <span className="inline-flex items-center gap-1">
                <span
                  className="w-2 h-2 rounded-[2px] bg-[#F2CCD5] border border-[#EE0033]"
                  aria-hidden="true"
                />
                Chưa khai trương ({PRE_LAUNCH_MARKETS.length})
              </span>
            </div>
          )}
        </div>

        {/* Cartographic disclaimer line */}
        <div className="relative z-20 px-4 sm:px-6 lg:px-8 py-1 text-[9.5px] sm:text-[10px] text-[#2E2E2E] leading-tight shrink-0 bg-[#E8E8E8] border-t border-black/8">
          <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-x-4 gap-y-0.5">
            <span>
              Đường vòng cung mang tính biểu tượng về hành trình mở rộng thị trường, không đại diện tuyến cáp viễn thông thực tế.
            </span>
            <span className="whitespace-nowrap">
              Dữ liệu: Natural Earth 50m (TopoJSON) · Mercator · Hoàng Sa và Trường Sa thuộc chủ quyền Việt Nam
            </span>
          </div>
        </div>

        {/* Slim bottom timeline rail */}
        <div className="relative z-30 shrink-0" onClick={(e) => e.stopPropagation()}>
          <TimelineRail
            progress={progress}
            currentYear={activeStep.yearNum}
            launchedCount={activeStep.launchedCount}
            hasPreLaunch={activeStep.hasPreLaunch}
            isPlaying={isPlaying}
            onScrub={handleScrub}
            onTogglePlay={handleTogglePlay}
            onReplay={handleReplay}
          />
        </div>

        {/* Whisper-slim non-blocking micro tooltip on desktop hover */}
        {!isMobile && hoveredMarket && !pinnedMarket && (
          <CountryHoverTip
            market={hoveredMarket}
            anchorX={popoverAnchor.x}
            anchorY={popoverAnchor.y}
          />
        )}

        {/* Slim edge-docked detail drawer opened strictly on explicit click/tap */}
        {pinnedMarket && (
          <CountryPopover
            market={pinnedMarket}
            isMobile={isMobile}
            onClose={() => {
              clearLeaveTimer();
              setPinnedMarket(null);
              setHoveredMarket(null);
            }}
          />
        )}
      </div>
    </div>
  );
}

export { LAUNCHED_MARKETS, PRE_LAUNCH_MARKETS, formatViDate };
