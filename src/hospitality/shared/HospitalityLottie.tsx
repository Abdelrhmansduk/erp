import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { SquircleIcon, type HospIconKey } from './HospIcons';
import {
  HOSP_LOTTIE_PACK,
  readCustomHospitalityLottie,
  subscribeCustomHospitalityLottie,
  type HospLottieScene,
} from './hospitalityLottiePack';
import {
  evaluateLottieFrame,
  isValidLottieData,
  type EvaluatedSvgNode,
  type LottieAnimationData,
} from './lottieSvgEngine';

const lottieFetchCache = new Map<string, Promise<LottieAnimationData>>();

function fetchLottieJson(url: string): Promise<LottieAnimationData> {
  const cached = lottieFetchCache.get(url);
  if (cached) return cached;

  const promise = fetch(url)
    .then(async resp => {
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const json: unknown = await resp.json();
      if (!isValidLottieData(json)) throw new Error('Invalid Lottie JSON');
      return json;
    })
    .catch(err => {
      lottieFetchCache.delete(url);
      throw err;
    });

  lottieFetchCache.set(url, promise);
  return promise;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function renderEvaluatedNode(node: EvaluatedSvgNode): ReactElement | null {
  if (node.kind === 'solid') {
    return (
      <rect
        key={node.key}
        transform={node.transform || undefined}
        opacity={node.opacity < 0.999 ? node.opacity : undefined}
        width={node.solidWidth ?? 0}
        height={node.solidHeight ?? 0}
        fill={node.solidColor ?? 'none'}
      />
    );
  }

  if (node.kind === 'group') {
    return (
      <g
        key={node.key}
        transform={node.transform || undefined}
        opacity={node.opacity < 0.999 ? node.opacity : undefined}
      >
        {node.children?.map(renderEvaluatedNode)}
      </g>
    );
  }

  if (!node.d) return null;

  let dashArray = node.stroke?.dashArray;
  let dashOffset = node.stroke?.dashOffset;
  let pathLength: number | undefined;

  if (node.trim && node.stroke) {
    const startPct = Math.max(0, Math.min(100, node.trim.start));
    const endPct = Math.max(0, Math.min(100, node.trim.end));
    const low = Math.min(startPct, endPct);
    const high = Math.max(startPct, endPct);
    const visibleLen = Math.max(0, high - low);
    pathLength = 100;
    dashArray = `${visibleLen} 100`;
    dashOffset = -(low + (node.trim.offset / 360) * 100);
  }

  return (
    <path
      key={node.key}
      d={node.d}
      transform={node.transform || undefined}
      opacity={node.opacity < 0.999 ? node.opacity : undefined}
      pathLength={pathLength}
      fill={node.fill ? node.fill.color : 'none'}
      fillOpacity={node.fill && node.fill.opacity < 0.999 ? node.fill.opacity : undefined}
      fillRule={node.fill?.fillRule === 'evenodd' ? 'evenodd' : undefined}
      stroke={node.stroke ? node.stroke.color : undefined}
      strokeOpacity={node.stroke && node.stroke.opacity < 0.999 ? node.stroke.opacity : undefined}
      strokeWidth={node.stroke ? node.stroke.width : undefined}
      strokeLinecap={node.stroke ? node.stroke.lineCap : undefined}
      strokeLinejoin={node.stroke ? node.stroke.lineJoin : undefined}
      strokeDasharray={dashArray}
      strokeDashoffset={dashOffset}
    />
  );
}

export interface HospitalityLottieProps {
  /** Named scene from the Hospitality Coffee Shop Lottie Pack. */
  scene?: HospLottieScene;
  /** Direct `.json` Lottie URL (overrides `scene` URL if provided). */
  src?: string | null;
  /** Direct parsed Lottie JSON object (useful for instant previews and unit tests). */
  animationData?: LottieAnimationData | null;
  /** Accessible label for screen readers. */
  ariaLabel?: string;
  /** Playback speed multiplier (default `1`). */
  speed?: number;
  /** Loop continuously (default `true`). */
  loop?: boolean;
  /** Play automatically (default `true`; respects `prefers-reduced-motion` unless `forcePlay` is true). */
  autoplay?: boolean;
  /** Override reduced-motion pause when user explicitly clicks preview in admin settings. */
  forcePlay?: boolean;
  /** Fallback Mobbin squircle icon if JSON fetch fails offline. */
  fallbackIcon?: HospIconKey | null;
  /** Container CSS classes. */
  className?: string;
}

export function HospitalityLottie({
  scene = 'espresso',
  src,
  animationData,
  ariaLabel,
  speed = 1,
  loop = true,
  autoplay = true,
  forcePlay = false,
  fallbackIcon,
  className = 'h-40 w-56',
}: HospitalityLottieProps) {
  const packEntry = HOSP_LOTTIE_PACK[scene];
  const resolvedUrl = src || packEntry.url;
  const resolvedFallbackIcon = fallbackIcon ?? packEntry.fallbackIcon;
  const resolvedLabel = ariaLabel ?? packEntry.titleAr;

  const [overrideVersion, setOverrideVersion] = useState(0);
  const [loadedData, setLoadedData] = useState<LottieAnimationData | null>(null);
  const [failed, setFailed] = useState(false);
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    return subscribeCustomHospitalityLottie(() => setOverrideVersion(v => v + 1));
  }, []);

  const customOverride = useMemo(() => {
    if (animationData || src) return null;
    void overrideVersion;
    return readCustomHospitalityLottie(scene);
  }, [animationData, src, scene, overrideVersion]);

  const activeData = animationData ?? customOverride ?? loadedData;

  useEffect(() => {
    if (animationData || customOverride) {
      setFailed(false);
      return;
    }
    let cancelled = false;
    setFailed(false);
    fetchLottieJson(resolvedUrl)
      .then(json => {
        if (!cancelled) {
          setLoadedData(json);
          setFrame(json.ip + (json.op - json.ip) * 0.25);
        }
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [animationData, customOverride, resolvedUrl]);

  useEffect(() => {
    if (!activeData) return;
    const span = Math.max(1, activeData.op - activeData.ip);
    const restingFrame = activeData.ip + span * 0.35;

    if (!autoplay || (!forcePlay && prefersReducedMotion())) {
      setFrame(restingFrame);
      return;
    }

    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      setFrame(restingFrame);
      return;
    }

    let rafId = 0;
    const fps = Math.max(1, activeData.fr) * Math.max(0.1, speed);
    const startMs = performance.now();

    const tick = (nowMs: number) => {
      const elapsedFrames = ((nowMs - startMs) / 1000) * fps;
      if (!loop && elapsedFrames >= span) {
        setFrame(activeData.op - 0.01);
        return;
      }
      setFrame(activeData.ip + (elapsedFrames % span));
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [activeData, autoplay, forcePlay, loop, speed]);

  const nodes = useMemo<EvaluatedSvgNode[]>(() => {
    if (!activeData) return [];
    return evaluateLottieFrame(activeData, frame);
  }, [activeData, frame]);

  if (failed && !activeData) {
    return (
      <div className={`inline-flex items-center justify-center ${className}`} role="img" aria-label={resolvedLabel}>
        <SquircleIcon icon={resolvedFallbackIcon} size="xl" />
      </div>
    );
  }

  if (!activeData) {
    return (
      <div
        className={`inline-flex items-center justify-center rounded-[24px] bg-[#f3f3f3]/70 ${className}`}
        role="img"
        aria-label={resolvedLabel}
      >
        <SquircleIcon icon={resolvedFallbackIcon} size="lg" />
      </div>
    );
  }

  return (
    <div
      className={`inline-flex items-center justify-center select-none ${className}`}
      role="img"
      aria-label={resolvedLabel}
      data-lottie-scene={scene}
    >
      <svg
        viewBox={`0 0 ${activeData.w} ${activeData.h}`}
        className="h-full w-full overflow-visible"
        preserveAspectRatio="xMidYMid meet"
        aria-hidden="true"
      >
        {nodes.map(renderEvaluatedNode)}
      </svg>
    </div>
  );
}
