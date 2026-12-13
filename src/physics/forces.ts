import type { Collider, RigidBody, World } from '@dimforge/rapier2d-compat';
import {
  CANNON_CHARGE_SECONDS,
  CANNON_COOLDOWN,
  CANNON_EXIT_GAP,
  CANNON_INTAKE_MARGIN,
  CANNON_MAX_RADIUS,
  CANNON_SPEED,
  CANNON_SPEED_JITTER,
  CANNON_SPEED_STEP,
  FAN_ACCEL,
  FAN_RANGE,
  FIXED_DT,
  SPRING_COOLDOWN,
  SPRING_SENSOR,
  SPRING_SPEED,
} from '../config';
import { localToWorld, worldToLocal } from '../model/geometry';
import type { ForceKind, ForcePart, Part, Vec2 } from '../model/types';
import { getRapier } from './rapier';

/** 力部品が発動した（ばね・大砲）。扇風機は毎ステップ働くので数えない。 */
export interface Launch {
  partId: string;
  kind: 'spring' | 'cannon';
}

/** 部品のローカル座標にあるセンサーの箱。x, y は中心、hx, hy は半分の大きさ。 */
export interface SensorBox {
  x: number;
  y: number;
  hx: number;
  hy: number;
}

export function isForcePart(part: Part): part is ForcePart {
  return part.kind === 'spring' || part.kind === 'cannon' || part.kind === 'fan';
}

/** 力部品のセンサー（DES-06）。ばね: −y の面に厚さ SPRING_SENSOR。大砲: 筒全体を CANNON_INTAKE_MARGIN だけ広げた取り込みの箱。扇風機: 前面から FAN_RANGE、幅 h。 */
export function forceSensorBox(part: ForcePart): SensorBox {
  const { w, h } = part;
  switch (part.kind) {
    case 'spring':
      return { x: 0, y: -h / 2 - SPRING_SENSOR / 2, hx: w / 2, hy: SPRING_SENSOR / 2 };
    case 'cannon':
      return { x: 0, y: 0, hx: w / 2 + CANNON_INTAKE_MARGIN, hy: h / 2 + CANNON_INTAKE_MARGIN };
    case 'fan':
      return { x: w / 2 + FAN_RANGE / 2, y: 0, hx: FAN_RANGE / 2, hy: h / 2 };
  }
}

/** ばねが物体を押し出す向き（ローカル −y を回した単位ベクトル）。 */
export function springNormal(part: ForcePart): Vec2 {
  return { x: Math.sin(part.angle), y: -Math.cos(part.angle) };
}

/** 大砲の取り込みの箱の中心（世界座標）。筒の中心と同じで、取り込んだ物体はためている間ここに置かれる。 */
export function cannonIntakeCenter(part: ForcePart): Vec2 {
  const box = forceSensorBox(part);
  return localToWorld(part, { x: box.x, y: box.y });
}

/**
 * 大砲の弾の速さ。rng があれば CANNON_SPEED を ±CANNON_SPEED_JITTER の範囲で CANNON_SPEED_STEP 刻みにずらす
 * （61 段階を一様に。rng を 1 回だけ使う）。なければ CANNON_SPEED のまま。向きは変えない。
 */
export function cannonShotSpeed(rng?: () => number): number {
  if (!rng) return CANNON_SPEED;
  const n = Math.round(CANNON_SPEED_JITTER / CANNON_SPEED_STEP);
  const k = Math.min(2 * n, Math.floor(rng() * (2 * n + 1))) - n;
  return CANNON_SPEED * (1 + k * CANNON_SPEED_STEP);
}

/** 大砲の砲口の先（世界座標。取り込みの箱の外）。撃たれた物体はここへ移される。 */
export function cannonMuzzlePoint(part: ForcePart): Vec2 {
  return localToWorld(part, { x: part.w / 2 + CANNON_EXIT_GAP, y: 0 });
}

/** 物体の中心を通る外接円の半径。剛体の原点から、コライダーの形のいちばん遠い点まで。 */
function circumradius(body: RigidBody): number {
  const R = getRapier();
  let radius = 0;
  for (let i = 0; i < body.numColliders(); i++) {
    const shape = body.collider(i).shape;
    if (shape instanceof R.Ball) {
      radius = Math.max(radius, shape.radius);
    } else if (shape instanceof R.Cuboid) {
      radius = Math.max(radius, Math.hypot(shape.halfExtents.x, shape.halfExtents.y));
    } else if (shape instanceof R.ConvexPolygon) {
      for (let k = 0; k + 1 < shape.vertices.length; k += 2) {
        radius = Math.max(radius, Math.hypot(shape.vertices[k], shape.vertices[k + 1]));
      }
    }
  }
  return radius;
}

/** 間隔はシミュレーションの時間（ステップ数 × FIXED_DT）で測る。 */
const toSteps = (seconds: number): number => Math.round(seconds / FIXED_DT);
const SPRING_COOLDOWN_STEPS = toSteps(SPRING_COOLDOWN);
const CANNON_COOLDOWN_STEPS = toSteps(CANNON_COOLDOWN);
const CANNON_CHARGE_STEPS = toSteps(CANNON_CHARGE_SECONDS);

interface Fan {
  part: ForcePart;
  sensor: Collider;
  /** 風向き（世界座標の単位ベクトル）。 */
  dir: Vec2;
}

interface Cannon {
  part: ForcePart;
  sensor: Collider;
  /** 取り込みの箱（ローカル座標）。 */
  intake: SensorBox;
  dir: Vec2;
  /** 筒の中心（世界座標）。ためている物体はここに置く。 */
  centre: Vec2;
  muzzle: Vec2;
}

/** 大砲がためている物体 1 つ。 */
interface Charge {
  body: RigidBody;
  cannon: Cannon;
  /** 取り込んだステップの番号。CANNON_CHARGE_STEPS たつと撃つ。 */
  since: number;
}

/** ためている剛体 1 つの様子（ForceSystem.held の要素）。progress は 0〜1 = 経過ステップ / ためのステップ数。 */
export interface HeldBody {
  handle: number;
  cannonId: string;
  progress: number;
}

/**
 * ばね・大砲・扇風機の働き（DES-06）。world.ts だけが使う。
 * センサーはどれも、マーブルと自由部品（dynamic な物体）にだけ反応する。
 * - ばね: 入った瞬間（world.ts がイベントで onSensorEnter を呼ぶ）。
 * - 大砲・扇風機: 毎ステップ beforeStep() が、センサーと重なっている物体を調べる。
 *   大砲は筒に触れた物体を取り込み（剛体を無効にして筒の中心へ）、CANNON_CHARGE_STEPS ためてから撃つ。
 */
export class ForceSystem {
  private readonly springs = new Map<string, ForcePart>();
  private readonly cannons: Cannon[] = [];
  private readonly fans: Fan[] = [];
  /** 物体のハンドル → (力部品の id → この step 番号になるまでは発動・取り込みをしない)。 */
  private readonly cooldowns = new Map<number, Map<string, number>>();
  /** くぎのジョイントを持つ剛体のハンドル。大砲は取り込まない（移すとジョイントと争う）。 */
  private readonly nailed = new Set<number>();
  /** 大砲がためている物体。取り込んだ順（= 撃つ期限の順）。 */
  private charges: Charge[] = [];
  private readonly chargingHandles = new Set<number>();
  private pending: Launch[] = [];
  /** 今のステップの番号。beforeStep() が進める。 */
  private tick = 0;

  /**
   * rng はレースの乱数（RaceSim が渡す）。あれば大砲の弾ごとに速さだけを少しずらす（向きは変えない。DES-06）。
   * なければ（エディタの下見など）毎回まったく同じに撃つ。
   */
  constructor(
    private readonly world: World,
    private readonly rng?: () => number,
  ) {}

  /** 力部品のセンサーのコライダーを登録する。 */
  addSensor(part: ForcePart, sensor: Collider): void {
    const dir = { x: Math.cos(part.angle), y: Math.sin(part.angle) };
    switch (part.kind) {
      case 'spring':
        this.springs.set(part.id, part);
        break;
      case 'cannon':
        this.cannons.push({
          part,
          sensor,
          intake: forceSensorBox(part),
          dir,
          centre: cannonIntakeCenter(part),
          muzzle: cannonMuzzlePoint(part),
        });
        break;
      case 'fan':
        this.fans.push({ part, sensor, dir });
        break;
    }
  }

  /** world.step() の直前に呼ぶ。扇風機が風を送り、大砲が、ための終わった物体を取り込んだ順に撃ってから、新しい物体を取り込む。 */
  beforeStep(): void {
    this.tick += 1;
    for (const fan of this.fans) this.blow(fan);
    this.fireCharged();
    for (const cannon of this.cannons) this.takeIn(cannon);
  }

  /** センサーに物体が入った。ばねだけがここで働く（大砲と扇風機は beforeStep で調べる）。 */
  onSensorEnter(sensorId: string, role: ForceKind, body: RigidBody): void {
    if (role !== 'spring') return;
    const spring = this.springs.get(sensorId);
    if (!spring || !this.claim(sensorId, body, SPRING_COOLDOWN_STEPS)) return;
    const n = springNormal(spring);
    const v = body.linvel();
    const along = v.x * n.x + v.y * n.y;
    body.setLinvel(
      { x: v.x - along * n.x + SPRING_SPEED * n.x, y: v.y - along * n.y + SPRING_SPEED * n.y },
      true,
    );
    this.pending.push({ partId: sensorId, kind: 'spring' });
  }

  /** この剛体はくぎのジョイントを持つ。大砲に撃たれない。 */
  markNailed(body: RigidBody): void {
    this.nailed.add(body.handle);
  }

  /** ここまでに発動した分を返して空にする。 */
  takeLaunches(): Launch[] {
    const launches = this.pending;
    this.pending = [];
    return launches;
  }

  /** 大砲がためている剛体。取り込んだ順。 */
  held(): HeldBody[] {
    return this.charges.map(({ body, cannon, since }) => ({
      handle: body.handle,
      cannonId: cannon.part.id,
      progress: (this.tick - since) / CANNON_CHARGE_STEPS,
    }));
  }

  /** 剛体を消す前に呼ぶ。その物体についての記録（ためも）を捨てる。 */
  forget(body: RigidBody): void {
    this.cooldowns.delete(body.handle);
    this.nailed.delete(body.handle);
    this.chargingHandles.delete(body.handle);
    this.charges = this.charges.filter((charge) => charge.body.handle !== body.handle);
  }

  // ---- 内部 ----

  /** 間隔の途中なら true。 */
  private cooling(partId: string, body: RigidBody): boolean {
    return this.tick < (this.cooldowns.get(body.handle)?.get(partId) ?? 0);
  }

  /** この物体が partId で発動した記録をつけ、cooldownSteps ステップのあいだ間隔にする。 */
  private cool(partId: string, body: RigidBody, cooldownSteps: number): void {
    let byPart = this.cooldowns.get(body.handle);
    if (!byPart) {
      byPart = new Map();
      this.cooldowns.set(body.handle, byPart);
    }
    byPart.set(partId, this.tick + cooldownSteps);
  }

  /** 間隔があいていれば発動の記録をつけて true。間隔の途中なら false。 */
  private claim(partId: string, body: RigidBody, cooldownSteps: number): boolean {
    if (this.cooling(partId, body)) return false;
    this.cool(partId, body, cooldownSteps);
    return true;
  }

  /** センサーと重なっている dynamic な剛体（大砲にためられているものは除く）。前のステップの終わりの状態。 */
  private overlapping(sensor: Collider): RigidBody[] {
    const found: RigidBody[] = [];
    // 消したばかりの剛体のコライダーは、次のステップまで交差の表に残っていて、null で届く。
    this.world.intersectionPairsWith(sensor, (other: Collider | null) => {
      const body = other?.parent();
      if (body?.isDynamic() && !this.chargingHandles.has(body.handle)) found.push(body);
    });
    return found;
  }

  private blow(fan: Fan): void {
    for (const body of this.overlapping(fan.sensor)) {
      const d = worldToLocal(fan.part, body.translation()).x - fan.part.w / 2;
      const fall = 1 - Math.min(Math.max(d, 0), FAN_RANGE) / FAN_RANGE;
      const impulse = body.mass() * FAN_ACCEL * fall * FIXED_DT;
      if (impulse > 0) body.applyImpulse({ x: fan.dir.x * impulse, y: fan.dir.y * impulse }, true);
    }
  }

  /** 筒に触れた物体を取り込む。中心が取り込みの箱の中にあるものだけ（箱のはみ出しは、触れたマーブルの中心が入る幅）。 */
  private takeIn(cannon: Cannon): void {
    const { part, intake } = cannon;
    for (const body of this.overlapping(cannon.sensor)) {
      const at = worldToLocal(part, body.translation());
      if (Math.abs(at.x - intake.x) > intake.hx || Math.abs(at.y - intake.y) > intake.hy) continue;
      if (circumradius(body) > CANNON_MAX_RADIUS || this.nailed.has(body.handle)) continue;
      if (this.cooling(part.id, body)) continue; // 撃ったばかりの物体は、間隔があくまで取り込まない
      this.charges.push({ body, cannon, since: this.tick });
      this.chargingHandles.add(body.handle);
      // ぶつからず、重力も受けない。筒の中心でじっとためる。
      body.setTranslation(cannon.centre, true);
      body.setLinvel({ x: 0, y: 0 }, true);
      body.setAngvel(0, true);
      body.setEnabled(false);
    }
  }

  /** ための終わった物体を、取り込んだ順に撃つ。 */
  private fireCharged(): void {
    const due = (charge: Charge): boolean => this.tick - charge.since >= CANNON_CHARGE_STEPS;
    const fired = this.charges.filter(due);
    if (fired.length === 0) return;
    this.charges = this.charges.filter((charge) => !due(charge));
    for (const { body, cannon } of fired) {
      this.chargingHandles.delete(body.handle);
      body.setEnabled(true);
      body.setTranslation(cannon.muzzle, true);
      const speed = cannonShotSpeed(this.rng);
      body.setLinvel({ x: cannon.dir.x * speed, y: cannon.dir.y * speed }, true);
      body.setAngvel(0, true);
      this.cool(cannon.part.id, body, CANNON_COOLDOWN_STEPS); // 間隔は撃った時から数える
      this.pending.push({ partId: cannon.part.id, kind: 'cannon' });
    }
  }
}
