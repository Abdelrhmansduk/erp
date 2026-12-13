// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import espressoJson from '../../../../public/hospitality/lottie/barista-espresso.json';
import filterV60Json from '../../../../public/hospitality/lottie/barista-filter-v60.json';
import icedReadyJson from '../../../../public/hospitality/lottie/barista-iced-ready.json';
import milkPourJson from '../../../../public/hospitality/lottie/barista-milk-pour.json';
import { HospitalityLottie } from '../HospitalityLottie';
import {
  HOSP_LOTTIE_PACK_LIST,
  clearCustomHospitalityLottie,
  hasCustomHospitalityLottie,
  isLottieJsonUrl,
  readCustomHospitalityLottie,
  resolveOrderLottieScene,
  saveCustomHospitalityLottie,
} from '../hospitalityLottiePack';
import {
  evalNumber,
  evaluateLottieFrame,
  isValidLottieData,
  solveCubicBezier,
  type LottieAnimatedProp,
  type LottieAnimationData,
} from '../lottieSvgEngine';
import { MenuItemMedia } from '../MenuItemMedia';

const PACK_DATA_BY_URL: Record<string, unknown> = {
  '/hospitality/lottie/barista-espresso.json': espressoJson,
  '/hospitality/lottie/barista-milk-pour.json': milkPourJson,
  '/hospitality/lottie/barista-filter-v60.json': filterV60Json,
  '/hospitality/lottie/barista-iced-ready.json': icedReadyJson,
};

describe('Hospitality Coffee Shop Lottie Pack & SVG Engine', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('ships all 4 valid Bodymovin Lottie JSON scenes in public/hospitality/lottie/', () => {
    expect(HOSP_LOTTIE_PACK_LIST).toHaveLength(4);

    for (const entry of HOSP_LOTTIE_PACK_LIST) {
      const parsed = PACK_DATA_BY_URL[entry.url];
      expect(isValidLottieData(parsed)).toBe(true);

      const data = parsed as LottieAnimationData;
      expect(data.w).toBe(360);
      expect(data.h).toBe(260);
      expect(data.fr).toBe(30);
      expect(data.op).toBeGreaterThan(data.ip);

      // Evaluate across multiple keyframes of the 120-frame loop
      for (const f of [0, 30, 60, 90, 119]) {
        const nodes = evaluateLottieFrame(data, f);
        expect(nodes.length).toBeGreaterThan(0);
      }
    }
  });

  it('interpolates cubic-bezier keyframes and maps order lifecycle stages accurately', () => {
    expect(solveCubicBezier(0.42, 0, 0.58, 1, 0)).toBe(0);
    expect(solveCubicBezier(0.42, 0, 0.58, 1, 0.5)).toBeCloseTo(0.5, 2);
    expect(solveCubicBezier(0.42, 0, 0.58, 1, 1)).toBe(1);

    const prop: LottieAnimatedProp<number> = {
      a: 1,
      k: [
        { t: 0, s: [10], e: [50], o: { x: 0, y: 0 }, i: { x: 1, y: 1 } },
        { t: 100, s: [50] },
      ],
    };
    expect(evalNumber(prop, 0)).toBe(10);
    expect(evalNumber(prop, 50)).toBeCloseTo(30, 1);
    expect(evalNumber(prop, 100)).toBe(50);

    expect(resolveOrderLottieScene('scheduled').scene).toBe('filter_v60');
    expect(resolveOrderLottieScene('new').scene).toBe('espresso');
    expect(resolveOrderLottieScene('preparing').scene).toBe('milk_pour');
    expect(resolveOrderLottieScene('ready').scene).toBe('iced_ready');
    expect(resolveOrderLottieScene('out_for_delivery').scene).toBe('iced_ready');
    expect(resolveOrderLottieScene('delivered').scene).toBe('iced_ready');
  });

  it('detects Lottie JSON URLs and validates custom IconScout JSON overrides', () => {
    expect(isLottieJsonUrl('/hospitality/lottie/barista-espresso.json')).toBe(true);
    expect(isLottieJsonUrl('https://cdn.example.com/coffee.json?v=2')).toBe(true);
    expect(isLottieJsonUrl('/hospitality/catalog/v60-pour-over.svg')).toBe(false);
    expect(isLottieJsonUrl(null)).toBe(false);

    expect(hasCustomHospitalityLottie('espresso')).toBe(false);
    expect(() => saveCustomHospitalityLottie('espresso', '{bad json')).toThrow();
    expect(() => saveCustomHospitalityLottie('espresso', JSON.stringify({ hello: 'world' }))).toThrow();

    const validRaw = JSON.stringify(espressoJson);
    saveCustomHospitalityLottie('espresso', validRaw);

    expect(hasCustomHospitalityLottie('espresso')).toBe(true);
    expect(readCustomHospitalityLottie('espresso')?.w).toBe(360);

    clearCustomHospitalityLottie('espresso');
    expect(hasCustomHospitalityLottie('espresso')).toBe(false);
  });

  it('renders HospitalityLottie SVG and MenuItemMedia Lottie JSON items cleanly', async () => {
    const sampleData = icedReadyJson as unknown as LottieAnimationData;

    const { container } = render(
      <HospitalityLottie
        scene="iced_ready"
        animationData={sampleData}
        autoplay={false}
        ariaLabel="مشروب ضيافة جاهز"
      />
    );
    expect(screen.getByRole('img', { name: 'مشروب ضيافة جاهز' })).toBeTruthy();
    expect(container.querySelector('svg')).toBeTruthy();
    expect(container.querySelectorAll('path').length).toBeGreaterThan(5);

    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify(sampleData), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;
    try {
      const mediaView = render(<MenuItemMedia imageUrl="/hospitality/lottie/barista-espresso.json" alt="إسبريسو متحرك" />);
      expect(await screen.findByRole('img', { name: 'إسبريسو متحرك' })).toBeTruthy();
      await vi.waitFor(() => {
        expect(mediaView.container.querySelector('svg')).toBeTruthy();
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
