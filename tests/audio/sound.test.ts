// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HIT_SOUND_MS, SOUND } from '../../src/config';
import { hitVolume, RateLimiter, SoundPlayer } from '../../src/audio/sound';

describe('hitVolume', () => {
  it('[REQ-RAC-10] hit volume grows with speed between 0.05 and 0.6', () => {
    expect(hitVolume(0)).toBe(0.05); expect(hitVolume(5)).toBeCloseTo(0.3); expect(hitVolume(100)).toBe(0.6);
  });

  it('[REQ-RAC-10] a negative or non-finite speed is the quietest hit', () => {
    for (const speed of [-3, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(hitVolume(speed)).toBe(0.05);
    }
  });
});

describe('RateLimiter', () => {
  it('[REQ-RAC-10] at most one hit per marble per 80 ms and 12 hits per second overall', () => {
    const r = new RateLimiter(80, 12);
    expect(r.allow(0, 0)).toBe(true); expect(r.allow(0, 50)).toBe(false); expect(r.allow(0, 80)).toBe(true);
    let n = 0; for (let i = 0; i < 20; i++) if (r.allow(i + 1, 100 + i)) n++; expect(n).toBe(10); // 1秒の窓で 0 と 80 を含め 12 回
  });

  it('[REQ-RAC-10] a rejected call does not count toward the per-second window or restart the marble interval', () => {
    const r = new RateLimiter(80, 12);
    expect(r.allow(0, 0)).toBe(true);
    for (let t = 10; t < 80; t += 10) expect(r.allow(0, t)).toBe(false); // too soon: rejected, not counted
    expect(r.allow(0, 80)).toBe(true); // 80 ms after the last allowed one, not after the last attempt
  });

  it('[REQ-RAC-10] the one-second window slides: an allowed hit frees its slot 1000 ms later', () => {
    const r = new RateLimiter(80, 12);
    for (let i = 0; i < 12; i++) expect(r.allow(i, i)).toBe(true); // 0..11 ms: twelve different marbles
    expect(r.allow(20, 500)).toBe(false); // the thirteenth within a second
    expect(r.allow(20, 999)).toBe(false); // the first (at 0 ms) is still inside the window
    expect(r.allow(20, 1000)).toBe(true); // it left the window
    expect(r.allow(21, 1000)).toBe(false); // but 1 ms to 11 ms are still inside: twelve again
    expect(r.allow(21, 1001)).toBe(true); // 1 ms left too
  });
});

/** What the fake records about one oscillator: enough to tell what was played, when and how loud. */
interface PlayedNote {
  type: string;
  hz: number[];
  start: number;
  stop: number;
  peak: number;
}

interface FakeGain {
  gain: {
    peak: number;
    setValueAtTime: () => void;
    linearRampToValueAtTime: (value: number) => void;
    exponentialRampToValueAtTime: () => void;
  };
  connect: () => void;
}

/** A stand-in for the parts of AudioContext that SoundPlayer uses; it records what would be played. */
function fakeContext(initialState: string = 'suspended') {
  const notes: PlayedNote[] = [];
  const createGain = (): FakeGain => {
    const gain: FakeGain['gain'] = {
      peak: 0,
      setValueAtTime: () => undefined,
      linearRampToValueAtTime: (value) => void (gain.peak = Math.max(gain.peak, value)),
      exponentialRampToValueAtTime: () => undefined,
    };
    return { gain, connect: () => undefined };
  };
  const ctx = {
    state: initialState,
    currentTime: 10,
    destination: {},
    resume: vi.fn(async () => {
      ctx.state = 'running';
    }),
    createGain,
    createOscillator: (): unknown => {
      const note: PlayedNote = { type: '', hz: [], start: -1, stop: -1, peak: 0 };
      let gainNode: FakeGain | null = null;
      notes.push(note);
      return {
        set type(value: string) {
          note.type = value;
        },
        frequency: {
          setValueAtTime: (hz: number) => void note.hz.push(hz),
          exponentialRampToValueAtTime: (hz: number) => void note.hz.push(hz),
        },
        connect: (node: FakeGain) => {
          gainNode = node;
          return node;
        },
        start: (when: number) => void (note.start = when),
        stop: (when: number) => {
          note.stop = when;
          note.peak = gainNode?.gain.peak ?? 0;
        },
      };
    },
  };
  return { ctx, notes, asContext: () => ctx as unknown as AudioContext };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('SoundPlayer without an AudioContext', () => {
  it('[REQ-RAC-10] every method is a silent no-op in an environment with no Web Audio', () => {
    const player = new SoundPlayer(); // jsdom has no AudioContext
    expect(() => {
      player.unlock();
      player.hit(0, 5);
      player.chime();
      player.fanfare();
    }).not.toThrow();
  });

  it('[REQ-RAC-10] a factory that returns null or throws is a silent no-op too', () => {
    for (const make of [() => null, () => { throw new Error('too many contexts'); }]) {
      const player = new SoundPlayer(make);
      expect(() => {
        player.unlock();
        player.hit(0, 5);
        player.chime();
        player.fanfare();
      }).not.toThrow();
    }
  });

  it('[REQ-RAC-10] a resume() that rejects is swallowed: unlock() attaches a rejection handler', () => {
    const rejection = Promise.reject(new Error('not allowed'));
    rejection.catch(() => undefined); // keep this test's own promise from being reported as unhandled
    const then = vi.spyOn(rejection, 'then'); // .catch(fn) and .then(a, fn) both go through then
    // A plain function, not a vi.fn: vitest's own tracking of a mock's promises would call then() as well.
    const refusing = { ...fakeContext().ctx, resume: () => rejection } as unknown as AudioContext;
    expect(() => new SoundPlayer(() => refusing).unlock()).not.toThrow();
    expect(then.mock.calls.some(([, onRejected]) => typeof onRejected === 'function')).toBe(true);
  });

  it('[REQ-RAC-10] the default factory uses window.AudioContext when it exists', () => {
    const { ctx } = fakeContext();
    const Fake = vi.fn(function () {
      return ctx;
    });
    vi.stubGlobal('AudioContext', Fake);
    try {
      new SoundPlayer().unlock();
      expect(Fake).toHaveBeenCalledTimes(1);
      expect(ctx.resume).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('SoundPlayer with a context', () => {
  it('[REQ-RAC-10] makes no context and no sound until unlock() is called', () => {
    const { notes, asContext } = fakeContext();
    const make = vi.fn(asContext);
    const player = new SoundPlayer(make);
    player.hit(0, 5);
    player.chime();
    player.fanfare();
    expect(make).not.toHaveBeenCalled();
    expect(notes).toHaveLength(0);
  });

  it('[REQ-RAC-10] unlock() creates the context once and resumes it each time', () => {
    const { ctx, asContext } = fakeContext();
    const make = vi.fn(asContext);
    const player = new SoundPlayer(make);
    player.unlock();
    player.unlock();
    expect(make).toHaveBeenCalledTimes(1);
    expect(ctx.resume).toHaveBeenCalledTimes(2);
  });

  it('[REQ-RAC-10] plays nothing while the context is not running, and nothing is queued for later', async () => {
    const { ctx, notes, asContext } = fakeContext();
    let release: () => void = () => undefined;
    ctx.resume.mockImplementation(() => new Promise<void>((resolve) => (release = resolve)));
    const player = new SoundPlayer(asContext);
    player.unlock(); // the context is created but still suspended
    player.hit(0, 5);
    player.chime();
    player.fanfare();
    ctx.state = 'running';
    release();
    await Promise.resolve();
    expect(notes).toHaveLength(0);
    player.hit(1, 5); // from now on it plays
    expect(notes).toHaveLength(1);
  });

  it('[REQ-RAC-10] plays one short percussive tone per hit, as loud as hitVolume(speed) says', () => {
    const { notes, asContext } = fakeContext();
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    const player = new SoundPlayer(asContext);
    player.unlock();
    player.hit(0, 5);
    expect(notes).toHaveLength(1);
    const [note] = notes;
    expect(note.peak).toBeCloseTo(hitVolume(5));
    expect(note.start).toBe(10); // now
    expect(note.stop - note.start).toBeGreaterThanOrEqual(HIT_SOUND_MS / 1000);
    expect(note.stop - note.start).toBeLessThan((HIT_SOUND_MS / 1000) * 2); // a click, not a note
  });

  it('[REQ-RAC-10] hits obey the limiter: 80 ms per marble and 12 per second overall', () => {
    const { notes, asContext } = fakeContext();
    const now = vi.spyOn(performance, 'now');
    const player = new SoundPlayer(asContext);
    player.unlock();

    now.mockReturnValue(0);
    player.hit(0, 5);
    now.mockReturnValue(50);
    player.hit(0, 5); // same marble 50 ms later
    expect(notes).toHaveLength(1);
    now.mockReturnValue(80);
    player.hit(0, 5);
    expect(notes).toHaveLength(2);

    for (let i = 0; i < 20; i++) {
      now.mockReturnValue(100 + i);
      player.hit(i + 1, 5);
    }
    expect(notes).toHaveLength(12); // twelve within the second, counting the first two
  });

  it('[REQ-RAC-10] the fanfare plays C5 E5 G5 C6 in rising order, one after another', () => {
    const { notes, asContext } = fakeContext();
    const player = new SoundPlayer(asContext);
    player.unlock();
    player.fanfare();
    expect(notes.map((n) => n.hz[0])).toEqual([523.25, 659.25, 783.99, 1046.5]);
    expect(notes.map((n) => n.hz[0])).toEqual([...SOUND.fanfare.hz]);
    for (let i = 1; i < notes.length; i++) expect(notes[i].start).toBeGreaterThan(notes[i - 1].start);
    for (const n of notes) expect(n.peak).toBeGreaterThan(0);
  });

  it('[REQ-RAC-10] the chime is a short two-note sound, shorter than the fanfare', () => {
    const { notes, asContext } = fakeContext();
    const player = new SoundPlayer(asContext);
    player.unlock();
    player.chime();
    expect(notes).toHaveLength(2);
    expect(notes[1].start).toBeGreaterThan(notes[0].start);
    const chimeEnd = Math.max(...notes.map((n) => n.stop));

    const fanfare = fakeContext();
    const other = new SoundPlayer(fanfare.asContext);
    other.unlock();
    other.fanfare();
    expect(chimeEnd).toBeLessThan(Math.max(...fanfare.notes.map((n) => n.stop)));
  });

  it('[REQ-RAC-10] a context that throws while playing never reaches the caller', () => {
    const { ctx, asContext } = fakeContext();
    const player = new SoundPlayer(asContext);
    player.unlock();
    ctx.createOscillator = () => {
      throw new Error('boom');
    };
    expect(() => {
      player.hit(0, 5);
      player.chime();
      player.fanfare();
    }).not.toThrow();
  });
});
