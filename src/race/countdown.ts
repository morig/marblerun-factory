import { COUNTDOWN } from '../config';

/** カウントダウンのある瞬間の絵。digit は数字、scale は大きさの倍率、alpha は不透明度（DES-21, REQ-RAC-12）。 */
export interface CountdownFrame {
  digit: number;
  scale: number;
  alpha: number;
}

/** カウントダウン全体の長さ（秒）。 */
export function countdownSeconds(): number {
  return COUNTDOWN.digits * COUNTDOWN.digitSeconds;
}

/**
 * 開始から elapsed 秒後の数字（3, 2, 1 を digitSeconds ずつ）。終わったら null。負の経過（NaN も）は 0 として扱う。
 * 各数字は、最初の popSeconds で拡大率が startScale → peakScale へ大きくなり（透明度 1）、
 * 残りで peakScale → endScale へ縮みながら透明度 1 → 0 へ消える。
 */
export function countdownFrame(elapsed: number): CountdownFrame | null {
  const { digits, digitSeconds, popSeconds, startScale, peakScale, endScale } = COUNTDOWN;
  const t = elapsed > 0 ? elapsed : 0;
  if (t >= countdownSeconds()) return null;
  const index = Math.floor(t / digitSeconds);
  const u = t - index * digitSeconds;
  const digit = digits - index;
  if (u < popSeconds) {
    return { digit, scale: startScale + ((peakScale - startScale) * u) / popSeconds, alpha: 1 };
  }
  const k = (u - popSeconds) / (digitSeconds - popSeconds);
  return { digit, scale: peakScale + (endScale - peakScale) * k, alpha: 1 - k };
}
