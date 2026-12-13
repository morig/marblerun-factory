import { describe, expect, it } from 'vitest';
import { COUNTDOWN } from '../../src/config';
import { countdownFrame, countdownSeconds } from '../../src/race/countdown';

/** The frame at `u` seconds into the digit that starts at `base` seconds. */
const at = (base: number, u: number) => countdownFrame(base + u)!;

describe('countdownFrame (DES-21)', () => {
  it('[REQ-RAC-12] counts 3, 2, 1, one per second, then ends', () => {
    expect([0, 0.5, 1, 1.5, 2, 2.99].map((t) => countdownFrame(t)?.digit)).toEqual([3, 3, 2, 2, 1, 1]);
    expect(countdownFrame(3)).toBeNull();
    expect(countdownFrame(10)).toBeNull();
    expect(countdownSeconds()).toBe(3);
  });

  it('[REQ-RAC-12] uses the constants of the plan: 3 digits of 1 s, pop 0.15 s from 0.3 to 1.25, shrink to 0.8', () => {
    expect(COUNTDOWN).toEqual({ digits: 3, digitSeconds: 1, popSeconds: 0.15, startScale: 0.3, peakScale: 1.25, endScale: 0.8, sizeRatio: 0.5 });
  });

  it('[REQ-RAC-12] each digit pops in fast, then shrinks while fading out', () => {
    const { popSeconds, startScale, peakScale, endScale, digitSeconds } = COUNTDOWN;
    for (const base of [0, 1, 2]) {
      expect(at(base, 0)).toMatchObject({ scale: startScale, alpha: 1 });
      expect(at(base, popSeconds).scale).toBeCloseTo(peakScale, 9);
      expect(at(base, popSeconds).alpha).toBe(1);

      // pop: the scale grows steadily to the peak, fully visible
      let previous: number = at(base, 0).scale;
      for (let i = 1; i <= 10; i++) {
        const frame = at(base, (popSeconds * i) / 10 - 1e-9);
        expect(frame.scale).toBeGreaterThan(previous);
        expect(frame.scale).toBeLessThanOrEqual(peakScale + 1e-6);
        expect(frame.alpha).toBe(1);
        previous = frame.scale;
      }

      // after the pop: the scale falls towards endScale and the digit fades towards nothing
      let scale: number = peakScale;
      let alpha = 1;
      for (let i = 1; i <= 20; i++) {
        const frame = at(base, popSeconds + ((digitSeconds - popSeconds) * i) / 21);
        expect(frame.scale).toBeLessThan(scale);
        expect(frame.alpha).toBeLessThan(alpha);
        expect(frame.scale).toBeGreaterThanOrEqual(endScale);
        expect(frame.alpha).toBeGreaterThan(0);
        scale = frame.scale;
        alpha = frame.alpha;
      }
      expect(at(base, 0.999).alpha).toBeLessThanOrEqual(0.02);
      expect(at(base, 0.999).scale).toBeCloseTo(endScale, 2);
    }
  });

  it('[REQ-RAC-12] every digit moves the same way: only the number differs', () => {
    for (const u of [0, 0.05, 0.15, 0.4, 0.9]) {
      const first = at(0, u);
      for (const base of [1, 2]) {
        expect(at(base, u).scale).toBeCloseTo(first.scale, 9);
        expect(at(base, u).alpha).toBeCloseTo(first.alpha, 9);
      }
    }
  });

  it('[REQ-RAC-12] a negative or unusable elapsed time counts as the start', () => {
    for (const t of [-1, -0.0001, Number.NaN, Number.NEGATIVE_INFINITY]) expect(countdownFrame(t)).toEqual(countdownFrame(0));
    expect(countdownFrame(Number.POSITIVE_INFINITY)).toBeNull();
    expect(countdownFrame(0)).toMatchObject({ digit: 3, scale: COUNTDOWN.startScale, alpha: 1 });
  });
});
