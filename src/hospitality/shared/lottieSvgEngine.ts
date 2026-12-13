/**
 * Zero-dependency Bodymovin / Lottie v5 SVG evaluation engine.
 *
 * Designed for Khalid Al-Sulaim ERP Hospitality Division:
 * - Zero external dependencies (0 npm audit vulnerabilities, zero CSP unsafe-eval).
 * - Renders standard Bodymovin / IconScout Lottie v5 JSON vector animations
 *   (shape layers `ty:4`, null parents `ty:3`, solid layers `ty:1`, precomps `ty:0`,
 *   nested groups `gr`, bezier paths `sh`, rounded rects `rc`, ellipses `el`,
 *   polystars `sr`, fills `fl`, strokes `st`, trim paths `tm`, and cubic-bezier keyframes).
 * - Baseline Widely Available SVG output compatible with Apple Safari (macOS & iOS 16.4+),
 *   Chrome, Edge, and Firefox.
 */

export interface LottieEasingHandle {
  x: number | number[];
  y: number | number[];
}

export type LottieKeyframeValue<T> = T extends number ? number | number[] : T;

export interface LottieKeyframe<T = number | number[]> {
  t: number;
  s?: LottieKeyframeValue<T>;
  e?: LottieKeyframeValue<T>;
  h?: number;
  o?: LottieEasingHandle;
  i?: LottieEasingHandle;
}

export interface LottieAnimatedProp<T = number | number[]> {
  a?: 0 | 1;
  k: T | Array<LottieKeyframe<T>>;
  s?: boolean;
  x?: LottieAnimatedProp<number>;
  y?: LottieAnimatedProp<number>;
}

export interface LottieBezierPathData {
  c?: boolean;
  v: Array<[number, number]>;
  i?: Array<[number, number]>;
  o?: Array<[number, number]>;
}

export type LottiePathKeyframe = {
  t: number;
  s?: LottieBezierPathData[];
  e?: LottieBezierPathData[];
  h?: number;
  o?: LottieEasingHandle;
  i?: LottieEasingHandle;
};

export interface LottiePathProp {
  a?: 0 | 1;
  k: LottieBezierPathData | LottiePathKeyframe[];
}

export interface LottieTransform {
  a?: LottieAnimatedProp<number[]>;
  p?: LottieAnimatedProp<number[]>;
  s?: LottieAnimatedProp<number[]>;
  r?: LottieAnimatedProp<number>;
  o?: LottieAnimatedProp<number>;
  sk?: LottieAnimatedProp<number>;
  sa?: LottieAnimatedProp<number>;
}

export interface LottieStrokeDash {
  n?: string;
  v: LottieAnimatedProp<number>;
}

export interface LottieShapeItem {
  ty: string;
  nm?: string;
  hd?: boolean;
  // Group ('gr')
  it?: LottieShapeItem[];
  // Rect ('rc') & Ellipse ('el')
  p?: LottieAnimatedProp<number[]>;
  s?: LottieAnimatedProp<number[]> | LottieAnimatedProp<number>;
  r?: LottieAnimatedProp<number> | number;
  // Path ('sh')
  ks?: LottiePathProp;
  // Polystar ('sr')
  sy?: number;
  pt?: LottieAnimatedProp<number>;
  or?: LottieAnimatedProp<number>;
  ir?: LottieAnimatedProp<number>;
  // Fill ('fl') & Stroke ('st')
  c?: LottieAnimatedProp<number[]>;
  o?: LottieAnimatedProp<number>;
  w?: LottieAnimatedProp<number>;
  lc?: number;
  lj?: number;
  ml?: number;
  d?: LottieStrokeDash[];
  // Trim Path ('tm')
  e?: LottieAnimatedProp<number>;
  // Group Transform ('tr') — shares properties with LottieTransform
  a?: LottieAnimatedProp<number[]>;
  sk?: LottieAnimatedProp<number>;
}

export interface LottieLayer {
  ty: number;
  ind?: number;
  nm?: string;
  parent?: number;
  refId?: string;
  ip?: number;
  op?: number;
  st?: number;
  sr?: number;
  hd?: boolean;
  ks?: LottieTransform;
  shapes?: LottieShapeItem[];
  // Solid layer ('ty: 1')
  sc?: string;
  sw?: number;
  sh?: number;
}

export interface LottieAsset {
  id: string;
  layers?: LottieLayer[];
}

export interface LottieAnimationData {
  v?: string;
  nm?: string;
  fr: number;
  ip: number;
  op: number;
  w: number;
  h: number;
  layers: LottieLayer[];
  assets?: LottieAsset[];
}

export interface EvaluatedFill {
  color: string;
  opacity: number;
  fillRule: 'nonzero' | 'evenodd';
}

export interface EvaluatedStroke {
  color: string;
  opacity: number;
  width: number;
  lineCap: 'butt' | 'round' | 'square';
  lineJoin: 'miter' | 'round' | 'bevel';
  dashArray?: string;
  dashOffset?: number;
}

export interface EvaluatedTrim {
  start: number;
  end: number;
  offset: number;
}

export interface EvaluatedSvgNode {
  kind: 'group' | 'path' | 'solid';
  key: string;
  transform: string;
  opacity: number;
  d?: string;
  fill?: EvaluatedFill | null;
  stroke?: EvaluatedStroke | null;
  trim?: EvaluatedTrim | null;
  solidColor?: string;
  solidWidth?: number;
  solidHeight?: number;
  children?: EvaluatedSvgNode[];
}

export function isValidLottieData(value: unknown): value is LottieAnimationData {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<LottieAnimationData>;
  return (
    typeof candidate.w === 'number' &&
    candidate.w > 0 &&
    typeof candidate.h === 'number' &&
    candidate.h > 0 &&
    typeof candidate.fr === 'number' &&
    candidate.fr > 0 &&
    typeof candidate.op === 'number' &&
    Array.isArray(candidate.layers)
  );
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Solves 1D cubic bezier easing y(x) for x in [0, 1]. */
export function solveCubicBezier(x1: number, y1: number, x2: number, y2: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (Math.abs(x1 - y1) < 1e-4 && Math.abs(x2 - y2) < 1e-4) return x;

  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;

  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;

  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sampleDerivX = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  const sampleY = (t: number) => ((ay * t + by) * t + cy) * t;

  let t = x;
  for (let i = 0; i < 6; i++) {
    const err = sampleX(t) - x;
    if (Math.abs(err) < 1e-5) break;
    const d = sampleDerivX(t);
    if (Math.abs(d) < 1e-5) break;
    t = clamp01(t - err / d);
  }
  return sampleY(t);
}

function handleCoord(v: number | number[] | undefined, fallback: number, axisIndex = 0): number {
  if (typeof v === 'number') return clamp01(v);
  if (Array.isArray(v) && v.length > 0) {
    const raw = v[Math.min(axisIndex, v.length - 1)];
    return typeof raw === 'number' ? clamp01(raw) : fallback;
  }
  return fallback;
}

function isKeyframeArray<T>(k: unknown): k is Array<LottieKeyframe<T>> {
  return Array.isArray(k) && k.length > 0 && typeof k[0] === 'object' && k[0] !== null && 't' in k[0];
}

export function evalNumber(prop: LottieAnimatedProp<number> | undefined, frame: number, fallback = 0): number {
  if (!prop) return fallback;
  const k = prop.k;
  if (typeof k === 'number') return k;
  if (Array.isArray(k) && typeof k[0] === 'number') return (k as unknown as number[])[0] ?? fallback;
  if (!isKeyframeArray<number>(k)) return fallback;

  if (k.length === 1 || frame <= k[0].t) {
    const s0 = k[0].s;
    return Array.isArray(s0) ? (s0[0] ?? fallback) : typeof s0 === 'number' ? s0 : fallback;
  }

  for (let idx = 0; idx < k.length - 1; idx++) {
    const cur = k[idx];
    const next = k[idx + 1];
    if (frame >= cur.t && frame < next.t) {
      const startVal = Array.isArray(cur.s) ? (cur.s[0] ?? fallback) : typeof cur.s === 'number' ? cur.s : fallback;
      if (cur.h === 1) return startVal;
      const rawEnd = cur.e !== undefined ? cur.e : next.s;
      const endVal = Array.isArray(rawEnd) ? (rawEnd[0] ?? startVal) : typeof rawEnd === 'number' ? rawEnd : startVal;
      const span = next.t - cur.t;
      if (span <= 0) return startVal;
      const rawProgress = clamp01((frame - cur.t) / span);
      const eased = solveCubicBezier(
        handleCoord(cur.o?.x, 0.33),
        handleCoord(cur.o?.y, 0.33),
        handleCoord(cur.i?.x, 0.67),
        handleCoord(cur.i?.y, 0.67),
        rawProgress
      );
      return startVal + (endVal - startVal) * eased;
    }
  }

  const last = k[k.length - 1];
  const prev = k[k.length - 2];
  const lastVal = last.s !== undefined ? last.s : prev?.e;
  return Array.isArray(lastVal) ? (lastVal[0] ?? fallback) : typeof lastVal === 'number' ? lastVal : fallback;
}

export function evalVector(prop: LottieAnimatedProp<number[]> | undefined, frame: number, fallback: number[]): number[] {
  if (!prop) return fallback;
  if (prop.s && (prop.x || prop.y)) {
    return [evalNumber(prop.x, frame, fallback[0] ?? 0), evalNumber(prop.y, frame, fallback[1] ?? 0)];
  }
  const k = prop.k;
  if (Array.isArray(k) && typeof k[0] === 'number') {
    return k as number[];
  }
  if (!isKeyframeArray<number[]>(k)) return fallback;

  if (k.length === 1 || frame <= k[0].t) {
    return Array.isArray(k[0].s) ? k[0].s : fallback;
  }

  for (let idx = 0; idx < k.length - 1; idx++) {
    const cur = k[idx];
    const next = k[idx + 1];
    if (frame >= cur.t && frame < next.t) {
      const startVec = Array.isArray(cur.s) ? cur.s : fallback;
      if (cur.h === 1) return startVec;
      const endCandidate = cur.e !== undefined ? cur.e : next.s;
      const endVec = Array.isArray(endCandidate) ? endCandidate : startVec;
      const span = next.t - cur.t;
      if (span <= 0) return startVec;
      const rawProgress = clamp01((frame - cur.t) / span);
      const len = Math.max(startVec.length, endVec.length);
      const out: number[] = [];
      for (let axis = 0; axis < len; axis++) {
        const sVal = startVec[axis] ?? 0;
        const eVal = endVec[axis] ?? sVal;
        const eased = solveCubicBezier(
          handleCoord(cur.o?.x, 0.33, axis),
          handleCoord(cur.o?.y, 0.33, axis),
          handleCoord(cur.i?.x, 0.67, axis),
          handleCoord(cur.i?.y, 0.67, axis),
          rawProgress
        );
        out.push(sVal + (eVal - sVal) * eased);
      }
      return out;
    }
  }

  const last = k[k.length - 1];
  const prev = k[k.length - 2];
  const lastVec = last.s !== undefined ? last.s : prev?.e;
  return Array.isArray(lastVec) ? lastVec : fallback;
}

function evalBezierPath(prop: LottiePathProp | undefined, frame: number): LottieBezierPathData | null {
  if (!prop) return null;
  const k = prop.k;
  if (!Array.isArray(k)) return k;
  if (k.length === 0) return null;

  if (k.length === 1 || frame <= k[0].t) {
    return k[0].s?.[0] ?? null;
  }

  for (let idx = 0; idx < k.length - 1; idx++) {
    const cur = k[idx];
    const next = k[idx + 1];
    if (frame >= cur.t && frame < next.t) {
      const startShape = cur.s?.[0];
      if (!startShape) return null;
      if (cur.h === 1) return startShape;
      const endShape = (cur.e ?? next.s)?.[0] ?? startShape;
      const span = next.t - cur.t;
      if (span <= 0 || startShape.v.length !== endShape.v.length) return startShape;
      const rawProgress = clamp01((frame - cur.t) / span);
      const eased = solveCubicBezier(
        handleCoord(cur.o?.x, 0.33),
        handleCoord(cur.o?.y, 0.33),
        handleCoord(cur.i?.x, 0.67),
        handleCoord(cur.i?.y, 0.67),
        rawProgress
      );
      const lerpPairs = (a: Array<[number, number]> | undefined, b: Array<[number, number]> | undefined) => {
        if (!a) return undefined;
        return a.map((pt, i): [number, number] => {
          const bp = b?.[i] ?? pt;
          return [pt[0] + (bp[0] - pt[0]) * eased, pt[1] + (bp[1] - pt[1]) * eased];
        });
      };
      return {
        c: startShape.c,
        v: lerpPairs(startShape.v, endShape.v) ?? startShape.v,
        i: lerpPairs(startShape.i, endShape.i),
        o: lerpPairs(startShape.o, endShape.o),
      };
    }
  }

  const last = k[k.length - 1];
  const prev = k[k.length - 2];
  return (last.s ?? prev?.e)?.[0] ?? null;
}

const fmt = (n: number) => Number(n.toFixed(2));

export function bezierToSvgPath(shape: LottieBezierPathData): string {
  const { v, i, o, c } = shape;
  if (!v || v.length === 0) return '';
  const parts: string[] = [`M ${fmt(v[0][0])} ${fmt(v[0][1])}`];

  for (let idx = 1; idx < v.length; idx++) {
    const prevV = v[idx - 1];
    const curV = v[idx];
    const outTan = o?.[idx - 1] ?? [0, 0];
    const inTan = i?.[idx] ?? [0, 0];
    if (outTan[0] === 0 && outTan[1] === 0 && inTan[0] === 0 && inTan[1] === 0) {
      parts.push(`L ${fmt(curV[0])} ${fmt(curV[1])}`);
    } else {
      parts.push(
        `C ${fmt(prevV[0] + outTan[0])} ${fmt(prevV[1] + outTan[1])}, ${fmt(curV[0] + inTan[0])} ${fmt(curV[1] + inTan[1])}, ${fmt(curV[0])} ${fmt(curV[1])}`
      );
    }
  }

  if (c && v.length > 1) {
    const lastIdx = v.length - 1;
    const lastV = v[lastIdx];
    const firstV = v[0];
    const outTan = o?.[lastIdx] ?? [0, 0];
    const inTan = i?.[0] ?? [0, 0];
    if (outTan[0] === 0 && outTan[1] === 0 && inTan[0] === 0 && inTan[1] === 0) {
      parts.push('Z');
    } else {
      parts.push(
        `C ${fmt(lastV[0] + outTan[0])} ${fmt(lastV[1] + outTan[1])}, ${fmt(firstV[0] + inTan[0])} ${fmt(firstV[1] + inTan[1])}, ${fmt(firstV[0])} ${fmt(firstV[1])} Z`
      );
    }
  }
  return parts.join(' ');
}

function rectToSvgPath(cx: number, cy: number, w: number, h: number, radius: number): string {
  const hw = Math.max(0, w / 2);
  const hh = Math.max(0, h / 2);
  const r = Math.max(0, Math.min(radius, hw, hh));
  const x0 = cx - hw;
  const y0 = cy - hh;
  const x1 = cx + hw;
  const y1 = cy + hh;
  if (r <= 0.01) {
    return `M ${fmt(x0)} ${fmt(y0)} L ${fmt(x1)} ${fmt(y0)} L ${fmt(x1)} ${fmt(y1)} L ${fmt(x0)} ${fmt(y1)} Z`;
  }
  return [
    `M ${fmt(x0 + r)} ${fmt(y0)}`,
    `L ${fmt(x1 - r)} ${fmt(y0)}`,
    `A ${fmt(r)} ${fmt(r)} 0 0 1 ${fmt(x1)} ${fmt(y0 + r)}`,
    `L ${fmt(x1)} ${fmt(y1 - r)}`,
    `A ${fmt(r)} ${fmt(r)} 0 0 1 ${fmt(x1 - r)} ${fmt(y1)}`,
    `L ${fmt(x0 + r)} ${fmt(y1)}`,
    `A ${fmt(r)} ${fmt(r)} 0 0 1 ${fmt(x0)} ${fmt(y1 - r)}`,
    `L ${fmt(x0)} ${fmt(y0 + r)}`,
    `A ${fmt(r)} ${fmt(r)} 0 0 1 ${fmt(x0 + r)} ${fmt(y0)}`,
    'Z',
  ].join(' ');
}

function ellipseToSvgPath(cx: number, cy: number, w: number, h: number): string {
  const rx = Math.max(0, w / 2);
  const ry = Math.max(0, h / 2);
  if (rx <= 0 || ry <= 0) return '';
  return [
    `M ${fmt(cx)} ${fmt(cy - ry)}`,
    `A ${fmt(rx)} ${fmt(ry)} 0 1 1 ${fmt(cx)} ${fmt(cy + ry)}`,
    `A ${fmt(rx)} ${fmt(ry)} 0 1 1 ${fmt(cx)} ${fmt(cy - ry)}`,
    'Z',
  ].join(' ');
}

function polystarToSvgPath(
  cx: number,
  cy: number,
  points: number,
  outerR: number,
  innerR: number,
  rotDeg: number,
  isPolygon: boolean
): string {
  const count = Math.max(3, Math.round(points));
  const step = (Math.PI * 2) / (isPolygon ? count : count * 2);
  const baseAngle = ((rotDeg - 90) * Math.PI) / 180;
  const total = isPolygon ? count : count * 2;
  const cmds: string[] = [];
  for (let i = 0; i < total; i++) {
    const r = isPolygon || i % 2 === 0 ? outerR : innerR;
    const angle = baseAngle + i * step;
    const px = cx + Math.cos(angle) * r;
    const py = cy + Math.sin(angle) * r;
    cmds.push(`${i === 0 ? 'M' : 'L'} ${fmt(px)} ${fmt(py)}`);
  }
  cmds.push('Z');
  return cmds.join(' ');
}

function rgbVecToCss(vec: number[]): string {
  const maxComp = Math.max(vec[0] ?? 0, vec[1] ?? 0, vec[2] ?? 0);
  const scale = maxComp <= 1.01 ? 255 : 1;
  const r = Math.round(Math.min(255, Math.max(0, (vec[0] ?? 0) * scale)));
  const g = Math.round(Math.min(255, Math.max(0, (vec[1] ?? 0) * scale)));
  const b = Math.round(Math.min(255, Math.max(0, (vec[2] ?? 0) * scale)));
  return `rgb(${r}, ${g}, ${b})`;
}

function buildSvgTransform(ks: LottieTransform | undefined, frame: number): { transform: string; opacity: number } {
  if (!ks) return { transform: '', opacity: 1 };
  const p = evalVector(ks.p, frame, [0, 0]);
  const a = evalVector(ks.a, frame, [0, 0]);
  const s = evalVector(ks.s, frame, [100, 100]);
  const r = evalNumber(ks.r, frame, 0);
  const o = clamp01(evalNumber(ks.o, frame, 100) / 100);
  const sk = ks.sk ? evalNumber(ks.sk, frame, 0) : 0;

  const ops: string[] = [];
  if (p[0] !== 0 || p[1] !== 0) ops.push(`translate(${fmt(p[0])} ${fmt(p[1])})`);
  if (r !== 0) ops.push(`rotate(${fmt(r)})`);
  if (sk !== 0) ops.push(`skewX(${fmt(-sk)})`);
  if (s[0] !== 100 || s[1] !== 100) ops.push(`scale(${fmt(s[0] / 100)} ${fmt(s[1] / 100)})`);
  if (a[0] !== 0 || a[1] !== 0) ops.push(`translate(${fmt(-a[0])} ${fmt(-a[1])})`);

  return { transform: ops.join(' '), opacity: o };
}

function buildParentTransformChain(
  layer: LottieLayer,
  layerMap: Map<number, LottieLayer>,
  frame: number,
  visited = new Set<number>()
): string {
  const own = buildSvgTransform(layer.ks, frame).transform;
  if (layer.parent === undefined) return own;
  if (visited.has(layer.parent)) return own;
  const parentLayer = layerMap.get(layer.parent);
  if (!parentLayer) return own;
  visited.add(layer.parent);
  const parentTransform = buildParentTransformChain(parentLayer, layerMap, frame, visited);
  return [parentTransform, own].filter(Boolean).join(' ');
}

function evaluateShapeItems(items: LottieShapeItem[], frame: number, keyPrefix: string): EvaluatedSvgNode[] {
  const childGroups: EvaluatedSvgNode[] = [];
  const subPaths: string[] = [];
  let fill: EvaluatedFill | null = null;
  let stroke: EvaluatedStroke | null = null;
  let trim: EvaluatedTrim | null = null;
  let groupTransformItem: LottieTransform | undefined;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.hd) continue;

    switch (item.ty) {
      case 'gr': {
        if (item.it) {
          const nested = evaluateShapeItems(item.it, frame, `${keyPrefix}-g${i}`);
          childGroups.unshift(...nested);
        }
        break;
      }
      case 'rc': {
        const pos = evalVector(item.p, frame, [0, 0]);
        const size = evalVector(item.s as LottieAnimatedProp<number[]> | undefined, frame, [0, 0]);
        const rad = typeof item.r === 'object' ? evalNumber(item.r, frame, 0) : (item.r ?? 0);
        const d = rectToSvgPath(pos[0] ?? 0, pos[1] ?? 0, size[0] ?? 0, size[1] ?? 0, rad);
        if (d) subPaths.push(d);
        break;
      }
      case 'el': {
        const pos = evalVector(item.p, frame, [0, 0]);
        const size = evalVector(item.s as LottieAnimatedProp<number[]> | undefined, frame, [0, 0]);
        const d = ellipseToSvgPath(pos[0] ?? 0, pos[1] ?? 0, size[0] ?? 0, size[1] ?? 0);
        if (d) subPaths.push(d);
        break;
      }
      case 'sh': {
        const bez = evalBezierPath(item.ks, frame);
        if (bez) {
          const d = bezierToSvgPath(bez);
          if (d) subPaths.push(d);
        }
        break;
      }
      case 'sr': {
        const pos = evalVector(item.p, frame, [0, 0]);
        const pts = evalNumber(item.pt, frame, 5);
        const outerR = evalNumber(item.or, frame, 10);
        const innerR = evalNumber(item.ir, frame, outerR * 0.5);
        const rot = typeof item.r === 'object' ? evalNumber(item.r, frame, 0) : (item.r ?? 0);
        const d = polystarToSvgPath(pos[0] ?? 0, pos[1] ?? 0, pts, outerR, innerR, rot, item.sy === 2);
        if (d) subPaths.push(d);
        break;
      }
      case 'tm': {
        const sProp = item.s as LottieAnimatedProp<number> | undefined;
        const start = evalNumber(sProp, frame, 0);
        const end = evalNumber(item.e, frame, 100);
        const offset = evalNumber(item.o, frame, 0);
        trim = { start, end, offset };
        break;
      }
      case 'fl': {
        const c = evalVector(item.c, frame, [0.08, 0.08, 0.08]);
        const o = clamp01(evalNumber(item.o, frame, 100) / 100);
        const ruleNum = typeof item.r === 'number' ? item.r : 1;
        fill = {
          color: rgbVecToCss(c),
          opacity: o,
          fillRule: ruleNum === 2 ? 'evenodd' : 'nonzero',
        };
        break;
      }
      case 'st': {
        const c = evalVector(item.c, frame, [0.08, 0.08, 0.08]);
        const o = clamp01(evalNumber(item.o, frame, 100) / 100);
        const w = Math.max(0, evalNumber(item.w, frame, 1));
        const lcMap: Record<number, 'butt' | 'round' | 'square'> = { 1: 'butt', 2: 'round', 3: 'square' };
        const ljMap: Record<number, 'miter' | 'round' | 'bevel'> = { 1: 'miter', 2: 'round', 3: 'bevel' };
        let dashArray: string | undefined;
        let dashOffset: number | undefined;
        if (item.d && item.d.length > 0) {
          const vals: number[] = [];
          for (const entry of item.d) {
            if (entry.n === 'o') {
              dashOffset = evalNumber(entry.v, frame, 0);
            } else {
              vals.push(Math.max(0, evalNumber(entry.v, frame, 0)));
            }
          }
          if (vals.length > 0) dashArray = vals.map(fmt).join(' ');
        }
        stroke = {
          color: rgbVecToCss(c),
          opacity: o,
          width: w,
          lineCap: lcMap[item.lc ?? 2] ?? 'round',
          lineJoin: ljMap[item.lj ?? 2] ?? 'round',
          dashArray,
          dashOffset,
        };
        break;
      }
      case 'tr': {
        groupTransformItem = {
          a: item.a,
          p: item.p,
          s: item.s as LottieAnimatedProp<number[]> | undefined,
          r: typeof item.r === 'object' ? item.r : undefined,
          o: item.o,
          sk: item.sk,
        };
        break;
      }
      default:
        break;
    }
  }

  const { transform, opacity } = buildSvgTransform(groupTransformItem, frame);
  const outNodes: EvaluatedSvgNode[] = [...childGroups];

  if (subPaths.length > 0 && (fill || stroke)) {
    outNodes.push({
      kind: 'path',
      key: `${keyPrefix}-p`,
      transform: '',
      opacity: 1,
      d: subPaths.join(' '),
      fill,
      stroke,
      trim,
    });
  }

  if (outNodes.length === 0) return [];
  if (!transform && opacity >= 0.999 && outNodes.length === 1) {
    return outNodes;
  }

  return [
    {
      kind: 'group',
      key: `${keyPrefix}-wrap`,
      transform,
      opacity,
      children: outNodes,
    },
  ];
}

function evaluateLayerList(
  layers: LottieLayer[],
  assetsMap: Map<string, LottieLayer[]>,
  frame: number,
  keyPrefix: string
): EvaluatedSvgNode[] {
  const layerMap = new Map<number, LottieLayer>();
  for (const l of layers) {
    if (l.ind !== undefined) layerMap.set(l.ind, l);
  }

  const rendered: EvaluatedSvgNode[] = [];

  // Bodymovin stacks index 0 on TOP, so SVG must paint from last layer to index 0
  for (let i = layers.length - 1; i >= 0; i--) {
    const layer = layers[i];
    if (layer.hd) continue;
    const ip = layer.ip ?? 0;
    const op = layer.op ?? Number.POSITIVE_INFINITY;
    if (frame < ip || frame >= op) continue;

    const st = layer.st ?? 0;
    const sr = layer.sr ?? 1;
    const localFrame = (frame - st) * sr;
    const transform = buildParentTransformChain(layer, layerMap, frame);
    const opacity = buildSvgTransform(layer.ks, frame).opacity;
    if (opacity <= 0.001) continue;

    if (layer.ty === 4 && layer.shapes) {
      const children = evaluateShapeItems(layer.shapes, frame, `${keyPrefix}-L${i}`);
      if (children.length > 0) {
        rendered.push({
          kind: 'group',
          key: `${keyPrefix}-layer-${layer.ind ?? i}`,
          transform,
          opacity,
          children,
        });
      }
    } else if (layer.ty === 1 && layer.sc) {
      rendered.push({
        kind: 'solid',
        key: `${keyPrefix}-solid-${layer.ind ?? i}`,
        transform,
        opacity,
        solidColor: layer.sc,
        solidWidth: layer.sw ?? 0,
        solidHeight: layer.sh ?? 0,
      });
    } else if (layer.ty === 0 && layer.refId) {
      const precompLayers = assetsMap.get(layer.refId);
      if (precompLayers) {
        const children = evaluateLayerList(precompLayers, assetsMap, localFrame, `${keyPrefix}-pre${i}`);
        if (children.length > 0) {
          rendered.push({
            kind: 'group',
            key: `${keyPrefix}-precomp-${layer.ind ?? i}`,
            transform,
            opacity,
            children,
          });
        }
      }
    }
  }

  return rendered;
}

export function evaluateLottieFrame(animation: LottieAnimationData, rawFrame: number): EvaluatedSvgNode[] {
  const span = Math.max(1, animation.op - animation.ip);
  const clampedFrame = animation.ip + ((((rawFrame - animation.ip) % span) + span) % span);
  const assetsMap = new Map<string, LottieLayer[]>();
  for (const asset of animation.assets ?? []) {
    if (asset.id && Array.isArray(asset.layers)) {
      assetsMap.set(asset.id, asset.layers);
    }
  }
  return evaluateLayerList(animation.layers, assetsMap, clampedFrame, 'root');
}
