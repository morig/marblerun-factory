// Test-only: a 2D canvas context for jsdom (which has none) that remembers the calls made on it.
import { vi } from 'vitest';

/** One call on the context. props is there only when the context was asked to snapshot properties (see RecordingOptions). */
export type CanvasCall = { name: string; args: unknown[]; props?: Record<string, unknown> };

export interface RecordingOptions {
  /** Property names (e.g. 'fillStyle', 'globalAlpha') whose value at the moment of each call is kept in that call's props. */
  snapshot?: readonly string[];
}

/** A context whose drawing methods do nothing but record themselves; patterns and gradients are stubs. */
export function recordingContext(options: RecordingOptions = {}): { ctx: CanvasRenderingContext2D; calls: CanvasCall[] } {
  const calls: CanvasCall[] = [];
  const noop = (): void => undefined;
  const snapshot = options.snapshot;
  const ctx = new Proxy(
    {},
    {
      get(target: Record<string, unknown>, name: string) {
        if (name === 'createPattern') return () => ({ setTransform: noop });
        if (name === 'createLinearGradient') return () => ({ addColorStop: noop });
        if (name in target) return target[name];
        return (...args: unknown[]) => {
          const call: CanvasCall = { name, args };
          if (snapshot) call.props = Object.fromEntries(snapshot.map((key) => [key, target[key]]));
          calls.push(call);
        };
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
export function useRecordingCanvas(options: RecordingOptions = {}): { calls: CanvasCall[] } {
  const { ctx, calls } = recordingContext(options);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,'); // jsdom has no encoder
  return { calls };
}
