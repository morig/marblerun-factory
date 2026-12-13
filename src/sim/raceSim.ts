import {
  FIXED_DT,
  MARBLE_COLORS,
  MARBLE_COUNT,
  MARBLE_OUT_MARGIN,
  SPAWN_JITTER,
  SPAWN_SPACING,
  START_POS,
  STUCK_SECONDS,
  STUCK_SPEED,
} from '../config';
import { courseBottom } from '../model/course';
import type { Course, Pose, Vec2 } from '../model/types';
import { buildWorld, type HeldState, type PhysicsWorld } from '../physics/world';
import { mulberry32 } from './rng';

export type MarbleStatus = 'running' | 'finished' | 'out' | 'unranked';

export interface MarbleView {
  index: number;
  color: string;
  x: number;
  y: number;
  angle: number;
  /** 走行中は剛体の速度、ゴール・失格後は 0（カメラの先読みが使う）。 */
  vx: number;
  vy: number;
  status: MarbleStatus;
  rank: number | null;
  /** 大砲がためている（走行中のまま。位置は筒の中心、速度は 0。描かない。DES-07）。 */
  inCannon: boolean;
}

export type RaceEvent =
  | { type: 'finish'; marble: number; rank: number }
  | { type: 'out'; marble: number; reason: 'fell' | 'stuck' }
  | { type: 'hit'; marble: number; speed: number }
  | { type: 'launch'; partId: string; kind: 'spring' | 'cannon' };

export interface RaceResultEntry {
  marble: number;
  color: string;
  status: 'finished' | 'out' | 'unranked';
  rank: number | null;
}

/** 停止とみなす、連続したステップ数。 */
const STUCK_STEPS = Math.round(STUCK_SECONDS / FIXED_DT);

/** 出発位置: スタートの中心を通る横一列に SPAWN_SPACING 間隔で並べ、x と y に ±SPAWN_JITTER の一様乱数を足す（REQ-PRT-09, REQ-PHY-05）。 */
export function spawnPositions(start: Pose, rng: () => number): Vec2[] {
  const jitter = (): number => (rng() * 2 - 1) * SPAWN_JITTER;
  const middle = (MARBLE_COUNT - 1) / 2;
  return Array.from({ length: MARBLE_COUNT }, (_, i) => {
    const jx = jitter();
    const jy = jitter();
    return { x: start.x + (i - middle) * SPAWN_SPACING + jx, y: start.y + jy };
  });
}

/** マーブル1個の状態。剛体を消したあとも、最後に見えていた位置を持ち続ける。 */
interface MarbleState {
  status: MarbleStatus;
  rank: number | null;
  x: number;
  y: number;
  angle: number;
  /** 直近のステップでの速度。走行中だけ剛体から読み、ゴール・失格後は 0。 */
  vx: number;
  vy: number;
  /** 直近のステップでの速さ。 */
  speed: number;
  /** 速さが STUCK_SPEED 未満のまま続いているステップ数。 */
  stillSteps: number;
}

/** レースシミュレーション（DES-07）。マーブル8個を1つの物理世界で走らせ、ゴール・失格・「おわり」を判定する。 */
export class RaceSim {
  /** マーブルの中心がこの y を超えたら落下で失格。一番下の部品の下端の MARBLE_OUT_MARGIN 下（REQ-RAC-06）。 */
  private readonly outY: number;
  private readonly world: PhysicsWorld;
  private readonly states: MarbleState[];
  private stepCount = 0;
  private nextRank = 1;
  private disposed = false;

  constructor(course: Course, opts: { rng?: () => number } = {}) {
    this.outY = courseBottom(course) + MARBLE_OUT_MARGIN;
    const rng = opts.rng ?? mulberry32(Date.now());
    this.world = buildWorld(course, { rng });
    const start = course.parts.find((p) => p.kind === 'start');
    const origin: Pose = start ? { x: start.x, y: start.y, angle: 0 } : { ...START_POS, angle: 0 };
    this.states = spawnPositions(origin, rng).map((at, index) => {
      this.world.addMarble(index, at);
      return { status: 'running', rank: null, x: at.x, y: at.y, angle: 0, vx: 0, vy: 0, speed: 0, stillSteps: 0 };
    });
  }

  /** シミュレーション上の経過秒（ステップ数 × FIXED_DT）。 */
  get time(): number {
    return this.stepCount * FIXED_DT;
  }

  /** 1ステップ進める。レースが終わっていれば何もしない。 */
  step(): RaceEvent[] {
    if (this.disposed || this.isOver()) return [];
    const physics = this.world.step();
    this.stepCount++;
    const events: RaceEvent[] = [];

    for (const hit of physics.hits) {
      if (this.states[hit.marble]?.status === 'running') events.push({ type: 'hit', marble: hit.marble, speed: hit.speed });
    }
    for (const launch of physics.launches) events.push({ type: 'launch', partId: launch.partId, kind: launch.kind });

    this.refreshRunning();
    for (const index of physics.goalEnters) {
      const state = this.states[index];
      if (state?.status !== 'running') continue;
      state.rank = this.nextRank++;
      this.leave(index, 'finished');
      events.push({ type: 'finish', marble: index, rank: state.rank });
    }
    for (const [index, state] of this.states.entries()) {
      if (state.status !== 'running') continue;
      const reason = this.outReason(state);
      if (reason === null) continue;
      this.leave(index, 'out');
      events.push({ type: 'out', marble: index, reason });
    }
    return events;
  }

  /** 走行中のマーブルの位置と速さを剛体から読み直す。 */
  private refreshRunning(): void {
    for (const [index, state] of this.states.entries()) {
      const body = state.status === 'running' ? this.world.marble(index) : null;
      if (!body) continue;
      state.x = body.x;
      state.y = body.y;
      state.angle = body.angle;
      state.vx = body.vx;
      state.vy = body.vy;
      state.speed = Math.hypot(body.vx, body.vy);
    }
  }

  /** 失格の理由。まだなら null。停止は、STUCK_SPEED 未満が連続したときだけ数える（REQ-RAC-06）。 */
  private outReason(state: MarbleState): 'fell' | 'stuck' | null {
    if (state.y > this.outY) return 'fell';
    state.stillSteps = state.speed < STUCK_SPEED ? state.stillSteps + 1 : 0;
    return state.stillSteps >= STUCK_STEPS ? 'stuck' : null;
  }

  /** マーブルを走行から外し、剛体を消す。 */
  private leave(index: number, status: 'finished' | 'out' | 'unranked'): void {
    const state = this.states[index];
    state.status = status;
    state.vx = 0;
    state.vy = 0;
    this.world.removeMarble(index);
  }

  marbles(): MarbleView[] {
    const inCannon = this.world.held().marbles;
    return this.states.map((s, index) => ({
      index,
      color: MARBLE_COLORS[index],
      x: s.x,
      y: s.y,
      angle: s.angle,
      vx: s.vx,
      vy: s.vy,
      status: s.status,
      rank: s.rank,
      inCannon: inCannon.has(index),
    }));
  }

  /** 大砲がためている物体（世界の答えそのまま）。 */
  held(): HeldState {
    return this.world.held();
  }

  /** 残っている自由部品の姿勢。 */
  partPoses(): Map<string, Pose> {
    return this.world.partPoses();
  }

  /** 走行中のマーブルがいなければ true（AG-04）。 */
  isOver(): boolean {
    return this.states.every((s) => s.status !== 'running');
  }

  /** 走行中のマーブルを unranked にしてレースを終え、結果を返す（REQ-RAC-07）。何度呼んでも同じ結果。 */
  end(): RaceResultEntry[] {
    for (const [index, state] of this.states.entries()) {
      if (state.status === 'running') this.leave(index, 'unranked');
    }
    return this.result();
  }

  /** 結果: ゴールした順位順 → unranked → out（番号順）。走行中のマーブルは含めない。 */
  result(): RaceResultEntry[] {
    const entries: RaceResultEntry[] = [];
    this.states.forEach((s, marble) => {
      if (s.status === 'running') return;
      entries.push({ marble, color: MARBLE_COLORS[marble], status: s.status, rank: s.rank });
    });
    const order = { finished: 0, unranked: 1, out: 2 } as const;
    return entries.sort((a, b) => order[a.status] - order[b.status] || (a.rank ?? 0) - (b.rank ?? 0) || a.marble - b.marble);
  }

  /** 物理世界を解放する。2回呼んでよい。 */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.world.dispose();
  }
}
