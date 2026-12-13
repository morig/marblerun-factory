// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHIME_MIN_GAP_MS, HIT_BURST_MAX, HIT_BURST_WINDOW_MS, HIT_JITTER_MS, HIT_SOUND_MS, SOUND, SOUND_MASTER_GAIN } from '../../src/config';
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
  /** The gain node this oscillator was connected to. */
  gainNode: FakeNode | null;
}

/** A graph node of the fake: records where it was connected to. */
interface FakeNode {
  name: string;
  targets: FakeNode[];
  connect: (node: FakeNode) => FakeNode;
  gain?: {
    value: number;
    peak: number;
    setValueAtTime: () => void;
    linearRampToValueAtTime: (value: number) => void;
    exponentialRampToValueAtTime: () => void;
  };
}

/** A stand-in for the parts of AudioContext that SoundPlayer uses; it records what would be played and how it is wired. */
function fakeContext(initialState: string = 'suspended') {
  const notes: PlayedNote[] = [];
  const gains: FakeNode[] = [];
  const compressors: FakeNode[] = [];
  const streamDestinations: Array<FakeNode & { stream: { id: string } }> = [];
  const node = (name: string): FakeNode => {
    const n: FakeNode = {
      name,
      targets: [],
      connect: (target) => {
        n.targets.push(target);
        return target;
      },
    };
    return n;
  };
  const createGain = (): FakeNode => {
    const n = node('gain');
    const gain: NonNullable<FakeNode['gain']> = {
      value: 1,
      peak: 0,
      setValueAtTime: () => undefined,
      linearRampToValueAtTime: (value) => void (gain.peak = Math.max(gain.peak, value)),
      exponentialRampToValueAtTime: () => undefined,
    };
    n.gain = gain;
    gains.push(n);
    return n;
  };
  const ctx = {
    state: initialState,
    currentTime: 10,
    destination: node('destination'),
    resume: vi.fn(async () => {
      ctx.state = 'running';
    }),
    createGain,
    createMediaStreamDestination: (): FakeNode & { stream: { id: string } } => {
      const n = Object.assign(node('streamDestination'), { stream: { id: `recording-${streamDestinations.length}` } });
      streamDestinations.push(n);
      return n;
    },
    createDynamicsCompressor: (): FakeNode => {
      const n = node('compressor');
      compressors.push(n);
      return n;
    },
    createOscillator: (): unknown => {
      const note: PlayedNote = { type: '', hz: [], start: -1, stop: -1, peak: 0, gainNode: null };
      notes.push(note);
      return {
        set type(value: string) {
          note.type = value;
        },
        frequency: {
          setValueAtTime: (hz: number) => void note.hz.push(hz),
          exponentialRampToValueAtTime: (hz: number) => void note.hz.push(hz),
        },
        connect: (target: FakeNode) => {
          note.gainNode = target;
          return target;
        },
        start: (when: number) => void (note.start = when),
        stop: (when: number) => {
          note.stop = when;
          note.peak = note.gainNode?.gain?.peak ?? 0;
        },
      };
    },
  };
  return { ctx, notes, gains, compressors, streamDestinations, asContext: () => ctx as unknown as AudioContext };
}

/** A SoundPlayer on a fake context whose random source is fixed (default 0), already unlocked. */
function unlockedPlayer(random: () => number = () => 0) {
  const fake = fakeContext();
  const player = new SoundPlayer(fake.asContext, random);
  player.unlock();
  return { ...fake, player };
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
    const { notes, player } = unlockedPlayer();
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    player.hit(0, 5);
    expect(notes).toHaveLength(1);
    const [note] = notes;
    expect(note.peak).toBeCloseTo(hitVolume(5));
    expect(note.start).toBe(10); // now (no jitter with a random source fixed at 0)
    expect(note.stop - note.start).toBeGreaterThanOrEqual(HIT_SOUND_MS / 1000);
    expect(note.stop - note.start).toBeLessThan((HIT_SOUND_MS / 1000) * 2); // a click, not a note
  });

  it('[REQ-RAC-10] hits obey the limiter: 80 ms per marble and 12 per second overall', () => {
    const { ctx, notes, player } = unlockedPlayer();
    const now = vi.spyOn(performance, 'now');
    const at = (ms: number): void => {
      now.mockReturnValue(ms);
      ctx.currentTime = 10 + ms / 1000; // the audio clock runs with the page clock
    };

    at(0);
    player.hit(0, 5);
    at(50);
    player.hit(0, 5); // same marble 50 ms later
    expect(notes).toHaveLength(1);
    at(80);
    player.hit(0, 5);
    expect(notes).toHaveLength(2);

    for (let i = 0; i < 20; i++) {
      at(100 + i * 16); // one per frame: no burst, so only the limiter says no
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

describe('SoundPlayer output chain and coalescing (DES-16)', () => {
  it('[REQ-RAC-10] every tone goes through one master gain, then a compressor, then the destination', () => {
    const { ctx, notes, gains, compressors, player } = unlockedPlayer();
    // built once, when the context is created: master gain -> compressor -> destination
    expect(gains).toHaveLength(1);
    expect(compressors).toHaveLength(1);
    const [master] = gains;
    const [compressor] = compressors;
    expect(master.gain?.value).toBe(SOUND_MASTER_GAIN);
    expect(master.targets).toEqual([compressor]);
    expect(compressor.targets).toEqual([ctx.destination]);

    vi.spyOn(performance, 'now').mockReturnValue(1000);
    player.hit(0, 5);
    player.chime();
    ctx.currentTime += 5;
    player.fanfare();
    expect(notes.length).toBeGreaterThan(0);
    for (const note of notes) {
      expect(note.gainNode).not.toBe(master); // a per-tone gain of its own...
      expect(note.gainNode?.targets).toEqual([master]); // ...that feeds the master, never the destination
    }
    expect(gains.filter((g) => g.targets.includes(ctx.destination as unknown as FakeNode))).toHaveLength(0);
    expect(gains).toHaveLength(1 + notes.length);
  });

  it('[REQ-RAC-10] unlock() builds the chain once, however many taps come', () => {
    const { gains, compressors, player } = unlockedPlayer();
    player.unlock();
    player.unlock();
    expect(gains).toHaveLength(1);
    expect(compressors).toHaveLength(1);
  });

  it('[REQ-RAC-10] a context that cannot build the chain stays silent rather than playing straight to the destination', () => {
    const { ctx, notes, asContext } = fakeContext();
    ctx.createDynamicsCompressor = () => {
      throw new Error('no compressor');
    };
    const player = new SoundPlayer(asContext, () => 0);
    expect(() => {
      player.unlock();
      player.hit(0, 5);
      player.chime();
      player.fanfare();
    }).not.toThrow();
    expect(notes).toHaveLength(0);
  });

  it('[REQ-RAC-10] eight hits at the same instant give three tones', () => {
    const { notes, player } = unlockedPlayer();
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    for (let marble = 0; marble < 8; marble++) player.hit(marble, 8);
    expect(HIT_BURST_MAX).toBe(3);
    expect(notes).toHaveLength(HIT_BURST_MAX);
  });

  it('[REQ-RAC-10] the burst cap is on start times: hits a frame later are heard, and refused hits cost the limiter nothing', () => {
    const { ctx, notes, player } = unlockedPlayer();
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    for (let marble = 0; marble < 8; marble++) player.hit(marble, 8); // 3 heard, 5 refused
    expect(notes).toHaveLength(3);

    now.mockReturnValue(1017); // the next frame, 17 ms on: beyond the 15 ms window
    ctx.currentTime += 0.017;
    expect(HIT_BURST_WINDOW_MS).toBeLessThan(17);
    player.hit(3, 8); // marble 3 was refused a moment ago; that refusal did not start its own 80 ms
    player.hit(4, 8);
    player.hit(5, 8);
    player.hit(6, 8); // a fourth in this window
    expect(notes).toHaveLength(6);
  });

  it('[REQ-RAC-10] each hit starts a random 0..8 ms after now, so copies do not add in phase', () => {
    const randoms = [0, 0.25, 0.999];
    let next = 0;
    const { notes, player } = unlockedPlayer(() => randoms[next++]);
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    for (let marble = 0; marble < 3; marble++) player.hit(marble, 8);
    expect(HIT_JITTER_MS).toBe(8);
    const offsets = notes.map((n) => (n.start - 10) * 1000);
    expect(offsets[0]).toBeCloseTo(0);
    expect(offsets[1]).toBeCloseTo(2);
    expect(offsets[2]).toBeCloseTo(7.992);
    for (const offset of offsets) {
      expect(offset).toBeGreaterThanOrEqual(0);
      expect(offset).toBeLessThan(HIT_JITTER_MS);
    }
    for (const n of notes) expect(n.stop).toBeGreaterThan(n.start); // the tone's end moves with its start
  });

  it('[REQ-RAC-10] with the real random source the offsets stay inside 0..8 ms', () => {
    const { notes, player } = unlockedPlayer(Math.random);
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    for (let marble = 0; marble < 3; marble++) player.hit(marble, 8);
    for (const n of notes) {
      expect(n.start - 10).toBeGreaterThanOrEqual(0);
      expect(n.start - 10).toBeLessThan(HIT_JITTER_MS / 1000);
    }
  });

  it('[REQ-RAC-10] the fanfare and chimes in the same frame sound as the fanfare only', () => {
    const { notes, player } = unlockedPlayer();
    player.fanfare(); // a tie at the goal: the first finish plays the fanfare, five more arrive in the same step
    for (let i = 0; i < 5; i++) player.chime();
    expect(notes.map((n) => n.hz[0])).toEqual([...SOUND.fanfare.hz]);
  });

  it('[REQ-RAC-10] a chime is ignored for as long as the fanfare sounds, and plays once it has ended', () => {
    const { ctx, notes, player } = unlockedPlayer();
    player.fanfare();
    const { hz, stepS, lastNoteS } = SOUND.fanfare;
    const fanfareS = (hz.length - 1) * stepS + lastNoteS; // from its first note's start to its last note's end
    ctx.currentTime = 10 + fanfareS - 0.01;
    player.chime();
    expect(notes).toHaveLength(4); // still sounding
    ctx.currentTime = 10 + fanfareS + 0.01;
    player.chime();
    expect(notes).toHaveLength(6); // over: the chime's two notes
  });

  it('[REQ-RAC-10] two chimes 50 ms apart give one; 130 ms apart give two', () => {
    expect(CHIME_MIN_GAP_MS).toBe(120);
    const near = unlockedPlayer();
    near.player.chime();
    near.ctx.currentTime += 0.05;
    near.player.chime();
    expect(near.notes).toHaveLength(2); // one chime = two notes

    const far = unlockedPlayer();
    far.player.chime();
    far.ctx.currentTime += 0.13;
    far.player.chime();
    expect(far.notes).toHaveLength(4);
  });

  it('[REQ-RAC-10] an ignored chime does not push the next one back: the gap is from the last chime that sounded', () => {
    const { ctx, notes, player } = unlockedPlayer();
    player.chime(); // 10.00
    ctx.currentTime = 10.05;
    player.chime(); // ignored
    ctx.currentTime = 10.13; // 130 ms after the one that sounded, 80 ms after the ignored one
    player.chime();
    expect(notes).toHaveLength(4);
  });
});

describe('SoundPlayer recording tap (DES-16)', () => {
  it('[REQ-RAC-13] recordingStream taps the output after unlock, the same stream every time, null before unlock or without support', () => {
    const fake = fakeContext();
    const player = new SoundPlayer(fake.asContext);
    expect(player.recordingStream()).toBeNull(); // before unlock() there is no context
    expect(fake.streamDestinations).toHaveLength(0);

    player.unlock();
    const stream = player.recordingStream();
    expect(stream).not.toBeNull();
    expect(fake.streamDestinations).toHaveLength(1);
    expect(stream).toBe(fake.streamDestinations[0].stream);
    // the tap is after the compressor, beside the speakers: master -> compressor -> destination and -> recording
    const [master] = fake.gains;
    const [compressor] = fake.compressors;
    expect(compressor.targets).toEqual([fake.ctx.destination, fake.streamDestinations[0]]);
    expect(master.targets).toEqual([compressor]);
    expect(fake.streamDestinations[0].targets).toEqual([]); // and the recording node does not play to the speakers itself

    player.unlock(); // another tap on the screen
    expect(player.recordingStream()).toBe(stream);
    expect(player.recordingStream()).toBe(stream);
    expect(fake.streamDestinations).toHaveLength(1);
    expect(compressor.targets).toHaveLength(2); // wired once

    // a context with no way to record (older browsers)
    const old = fakeContext();
    delete (old.ctx as { createMediaStreamDestination?: unknown }).createMediaStreamDestination;
    const quiet = new SoundPlayer(old.asContext);
    quiet.unlock();
    expect(quiet.recordingStream()).toBeNull();
    expect(old.compressors[0].targets).toEqual([old.ctx.destination]);
  });

  it('[REQ-RAC-13] sounds played after the tap reach the recording through the master gain and the compressor', () => {
    const { notes, streamDestinations, player } = unlockedPlayer();
    player.recordingStream();
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    player.hit(0, 5);
    player.fanfare();
    const reaches = (from: FakeNode, to: FakeNode): boolean => from === to || from.targets.some((next) => reaches(next, to));
    expect(notes.length).toBeGreaterThan(0);
    for (const note of notes) expect(reaches(note.gainNode!, streamDestinations[0])).toBe(true);
  });

  it('[REQ-RAC-13] recordingStream is null when no context could be made, and never throws', () => {
    for (const make of [() => null, () => { throw new Error('too many contexts'); }]) {
      const player = new SoundPlayer(make);
      player.unlock();
      expect(player.recordingStream()).toBeNull();
    }
    expect(new SoundPlayer().recordingStream()).toBeNull(); // jsdom has no Web Audio
  });

  it('[REQ-RAC-13] a context that cannot build its output, or cannot make the recording node, gives null and stays silent-safe', () => {
    const noChain = fakeContext();
    noChain.ctx.createDynamicsCompressor = () => {
      throw new Error('no compressor');
    };
    const a = new SoundPlayer(noChain.asContext);
    a.unlock();
    expect(() => a.recordingStream()).not.toThrow();
    expect(a.recordingStream()).toBeNull();

    const broken = fakeContext();
    broken.ctx.createMediaStreamDestination = () => {
      throw new Error('boom');
    };
    const b = new SoundPlayer(broken.asContext);
    b.unlock();
    expect(() => b.recordingStream()).not.toThrow();
    expect(b.recordingStream()).toBeNull();
    // the sound itself is untouched
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    b.hit(0, 5);
    expect(broken.notes).toHaveLength(1);
    expect(broken.compressors[0].targets).toEqual([broken.ctx.destination]);
  });

  it('[REQ-RAC-13] if wiring the recording fails, nothing is half-connected and a later try can work', () => {
    const fake = fakeContext();
    const player = new SoundPlayer(fake.asContext);
    player.unlock();
    const [compressor] = fake.compressors;
    const connect = compressor.connect;
    compressor.connect = () => {
      throw new Error('cannot connect');
    };
    expect(player.recordingStream()).toBeNull();
    compressor.connect = connect;
    const stream = player.recordingStream();
    expect(stream).not.toBeNull();
    expect(compressor.targets).toEqual([fake.ctx.destination, fake.streamDestinations[1]]);
  });
});
