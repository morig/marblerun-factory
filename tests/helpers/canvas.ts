// Test-only: a 2D canvas context for jsdom (which has none) that remembers the calls made on it.
import { vi } from 'vitest';

export type CanvasCall = { name: string; args: unknown[] };

/** A context whose drawing methods do nothing but record themselves; patterns and gradients are stubs. */
export function recordingContext(): { ctx: CanvasRenderingContext2D; calls: CanvasCall[] } {
  const calls: CanvasCall[] = [];
  const noop = (): void => undefined;
  const ctx = new Proxy(
    {},
    {
      get(target: Record<string, unknown>, name: string) {
        if (name === 'createPattern') return () => ({ setTransform: noop });
        if (name === 'createLinearGradient') return () => ({ addColorStop: noop });
        if (name in target) return target[name];
        return (...args: unknown[]) => void calls.push({ name, args });
      },
      set(target: Record<string, unknown>, name: string, value: unknown) {
        target[name] = value;
        return true;
      },
    },
  ) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

/** Makes every canvas in the jsdom page hand out the recording context. Undo with vi.restoreAllMocks(). */
export function useRecordingCanvas(): { calls: CanvasCall[] } {
  const { ctx, calls } = recordingContext();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,'); // jsdom has no encoder
  return { calls };
}
