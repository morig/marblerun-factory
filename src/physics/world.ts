import type { Collider, ColliderDesc, EventQueue, RigidBody, World } from '@dimforge/rapier2d-compat';
import {
  FIXED_DT,
  FRICTION,
  GRAVITY,
  MARBLE_DENSITY,
  MARBLE_RADIUS,
  PART_DENSITY,
  PART_OUT_MARGIN,
  RESTITUTION,
  WALL_THICKNESS,
  WALL_TOP,
} from '../config';
import { courseBottom } from '../model/course';
import { localToWorld } from '../model/geometry';
import type { Course, ForceKind, ForcePart, Part, Pose, Vec2 } from '../model/types';
import { colliderDescOf } from './colliderDesc';
import { ForceSystem, forceSensorBox, isForcePart, type Launch } from './forces';
import { getRapier, type RapierModule } from './rapier';

/** 1回の step() で起きたこと。 */
export interface StepEvents {
  /**
   * マーブルが部品（固定・自由）に当たり始めた。壁とセンサーは数えない。
   * speed は、そのステップの前のマーブルの速さ（当たる前の速さ。跳ね返ったあとやばねの発射後の速さではない。DES-16）。
   */
  hits: { marble: number; speed: number }[];
  /** マーブルがゴールのセンサーに入った。 */
  goalEnters: number[];
  /** ばね・大砲が発動した。扇風機は毎ステップ働くので数えない。 */
  launches: Launch[];
}

export interface MarbleBodyState {
  x: number;
  y: number;
  angle: number;
  vx: number;
  vy: number;
}

/** 大砲がためている物体（DES-06）。 */
export interface HeldState {
  /** 大砲の id → ためている物体のうち最も古いものの進み（0〜1）。 */
  cannons: Map<string, number>;
  /** ためているマーブルの番号。 */
  marbles: Set<number>;
  /** ためている自由部品の id。 */
  parts: Set<string>;
}

export interface PhysicsWorld {
  step(): StepEvents;
  addMarble(index: number, at: Vec2, vel?: Vec2): void;
  removeMarble(index: number): void;
  marble(index: number): MarbleBodyState | null;
  /** 残っている自由部品だけ。 */
  partPoses(): Map<string, Pose>;
  /** 残っている任意の部品（固定部品も）。スタートは剛体を持たないので null。 */
  pose(partId: string): Pose | null;
  bodyType(partId: string): 'fixed' | 'dynamic' | null;
  material(partId: string): { friction: number; restitution: number } | null;
  /** 大砲がためている物体（見えず、筒の中心にいる）。 */
  held(): HeldState;
  dispose(): void;
}

// 衝突グループ（REQ-PHY-03）。Rapier は (membership << 16) | filter の32ビットで受け取る。
const MARBLE = 0x1;
const PART = 0x2;
const WALL = 0x4;
const SENSOR = 0x8;
const groups = (membership: number, filter: number): number => (membership << 16) | filter;

const MARBLE_GROUPS = groups(MARBLE, PART | WALL | SENSOR);
const FREE_PART_GROUPS = groups(PART, MARBLE | PART | WALL | SENSOR);
const FIXED_PART_GROUPS = groups(PART, MARBLE | PART);
const WALL_GROUPS = groups(WALL, MARBLE | PART);
const GOAL_GROUPS = groups(SENSOR, MARBLE);
/** 力部品のセンサー。動く物体（マーブルと自由部品）にだけ反応する。 */
const FORCE_SENSOR_GROUPS = groups(SENSOR, MARBLE | PART);

/** コライダーのハンドルから持ち主を引く表。イベントの振り分けに使う。 */
type ColliderOwner =
  | { kind: 'marble'; index: number }
  | { kind: 'part'; id: string }
  | { kind: 'wall' }
  | { kind: 'goal' }
  | { kind: 'sensor'; id: string; role: ForceKind };

/** コースの部品1つに対応する剛体と、その付属物。 */
interface PartBody {
  body: RigidBody;
  /** 自由部品（dynamic）なら true。それ以外は fixed。 */
  free: boolean;
  /** 部品本体の固体（または、ゴールならセンサー）のコライダー。 */
  main: Collider;
  /** くぎの位置に置いた、コライダーなしの固定アンカー。部品と一緒に消す。 */
  anchors: RigidBody[];
}

interface MarbleEntry {
  body: RigidBody;
  colliderHandle: number;
  /** 直近の step() が world.step の前に測った速さ。当たった音の大きさに使う（跳ね返ったあとの速さは使わない）。 */
  speedBefore: number;
}

/** rng はレースの乱数。大砲の弾をレースの種から少しずらすのに使う（ForceSystem）。なければずらさない。 */
export function buildWorld(course: Course, opts: { rng?: () => number } = {}): PhysicsWorld {
  return new RapierPhysicsWorld(course, opts.rng);
}

class RapierPhysicsWorld implements PhysicsWorld {
  private readonly R: RapierModule = getRapier();
  private readonly world: World;
  private readonly queue: EventQueue;
  private readonly owners = new Map<number, ColliderOwner>();
  private readonly parts = new Map<string, PartBody>();
  private readonly marbles = new Map<number, MarbleEntry>();
  private readonly forces: ForceSystem;
  /** 自由部品の中心がこの y を超えたら消す。一番下の部品の下端の PART_OUT_MARGIN 下（REQ-PRT-13）。 */
  private readonly partFloorY: number;

  constructor(course: Course, rng?: () => number) {
    const R = this.R;
    this.world = new R.World({ x: 0, y: GRAVITY });
    this.world.timestep = FIXED_DT;
    this.queue = new R.EventQueue(true);
    this.forces = new ForceSystem(this.world, rng);
    this.partFloorY = courseBottom(course) + PART_OUT_MARGIN;
    this.addWalls(course);
    for (const part of course.parts) this.addPart(part);
  }

  // ---- 構築 ----

  /** x=0 と x=幅 の外側に、内側の面がちょうどそこに来る固定の壁を置く。 */
  private addWalls(course: Course): void {
    const R = this.R;
    const bottom = course.height + PART_OUT_MARGIN;
    const hx = WALL_THICKNESS / 2;
    const hy = (bottom - WALL_TOP) / 2;
    const cy = (bottom + WALL_TOP) / 2;
    for (const cx of [-hx, course.width + hx]) {
      const body = this.world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(cx, cy));
      const desc = this.solid(R.ColliderDesc.cuboid(hx, hy)).setCollisionGroups(WALL_GROUPS);
      this.attach(desc, body, { kind: 'wall' });
    }
  }

  private addPart(part: Part): void {
    if (part.kind === 'start') return; // 出発位置の目印だけ。剛体もコライダーも持たない。
    const R = this.R;
    const free = part.kind === 'shape' && part.mobility === 'free';
    const bodyDesc = (free ? R.RigidBodyDesc.dynamic().setCcdEnabled(true) : R.RigidBodyDesc.fixed())
      .setTranslation(part.x, part.y)
      .setRotation(part.angle);
    const body = this.world.createRigidBody(bodyDesc);

    let desc = this.solid(colliderDescOf(part));
    let owner: ColliderOwner;
    if (part.kind === 'goal') {
      desc = desc.setSensor(true).setCollisionGroups(GOAL_GROUPS).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS);
      owner = { kind: 'goal' };
    } else {
      desc = desc.setCollisionGroups(free ? FREE_PART_GROUPS : FIXED_PART_GROUPS);
      if (free) desc = desc.setDensity(PART_DENSITY);
      owner = { kind: 'part', id: part.id };
    }
    const main = this.attach(desc, body, owner);
    if (isForcePart(part)) this.addForceSensor(part, body);

    const anchors: RigidBody[] = [];
    if (part.kind === 'shape' && free) {
      // くぎ: 世界座標のくぎ位置に固定アンカーを置き、部品を回転ジョイントでつなぐ（REQ-PRT-04）。
      for (const nail of part.nails) {
        const at = localToWorld(part, nail);
        const anchor = this.world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(at.x, at.y));
        this.world.createImpulseJoint(R.JointData.revolute({ x: 0, y: 0 }, nail), anchor, body, true);
        anchors.push(anchor);
      }
      if (anchors.length > 0) this.forces.markNailed(body);
    }
    this.parts.set(part.id, { body, free, main, anchors });
  }

  /** 力部品の本体（固体）に、働きを決めるセンサーを足す。 */
  private addForceSensor(part: ForcePart, body: RigidBody): void {
    const R = this.R;
    const box = forceSensorBox(part);
    let desc = R.ColliderDesc.cuboid(box.hx, box.hy)
      .setTranslation(box.x, box.y)
      .setSensor(true)
      .setCollisionGroups(FORCE_SENSOR_GROUPS);
    // ばねは入った瞬間に働く。自由部品はイベントを出さないので、センサー側で受ける。
    if (part.kind === 'spring') desc = desc.setActiveEvents(R.ActiveEvents.COLLISION_EVENTS);
    const sensor = this.attach(desc, body, { kind: 'sensor', id: part.id, role: part.kind });
    this.forces.addSensor(part, sensor);
  }

  /** 全コライダー共通の素材（REQ-PRT-12）。 */
  private solid(desc: ColliderDesc): ColliderDesc {
    return desc.setFriction(FRICTION).setRestitution(RESTITUTION);
  }

  /** コライダーを剛体に付け、持ち主の表に登録する。 */
  private attach(desc: ColliderDesc, body: RigidBody, owner: ColliderOwner): Collider {
    const collider = this.world.createCollider(desc, body);
    this.owners.set(collider.handle, owner);
    return collider;
  }

  // ---- マーブル ----

  addMarble(index: number, at: Vec2, vel: Vec2 = { x: 0, y: 0 }): void {
    if (this.marbles.has(index)) throw new Error(`Marble ${index} already exists`);
    const R = this.R;
    const body = this.world.createRigidBody(
      R.RigidBodyDesc.dynamic().setTranslation(at.x, at.y).setLinvel(vel.x, vel.y).setCcdEnabled(true),
    );
    const desc = this.solid(R.ColliderDesc.ball(MARBLE_RADIUS))
      .setDensity(MARBLE_DENSITY)
      .setCollisionGroups(MARBLE_GROUPS)
      .setActiveEvents(R.ActiveEvents.COLLISION_EVENTS);
    const collider = this.attach(desc, body, { kind: 'marble', index });
    this.marbles.set(index, { body, colliderHandle: collider.handle, speedBefore: Math.hypot(vel.x, vel.y) });
  }

  removeMarble(index: number): void {
    const entry = this.marbles.get(index);
    if (!entry) return;
    this.owners.delete(entry.colliderHandle);
    this.forces.forget(entry.body);
    this.world.removeRigidBody(entry.body);
    this.marbles.delete(index);
  }

  marble(index: number): MarbleBodyState | null {
    const entry = this.marbles.get(index);
    if (!entry) return null;
    const p = entry.body.translation();
    const v = entry.body.linvel();
    return { x: p.x, y: p.y, angle: entry.body.rotation(), vx: v.x, vy: v.y };
  }

  // ---- 部品の問い合わせ ----

  partPoses(): Map<string, Pose> {
    const poses = new Map<string, Pose>();
    for (const [id, entry] of this.parts) {
      if (entry.free) poses.set(id, poseOf(entry.body));
    }
    return poses;
  }

  pose(partId: string): Pose | null {
    const entry = this.parts.get(partId);
    return entry ? poseOf(entry.body) : null;
  }

  bodyType(partId: string): 'fixed' | 'dynamic' | null {
    const entry = this.parts.get(partId);
    if (!entry) return null;
    return entry.free ? 'dynamic' : 'fixed';
  }

  material(partId: string): { friction: number; restitution: number } | null {
    const entry = this.parts.get(partId);
    if (!entry) return null;
    return {
      friction: fromF32(entry.main.friction(), FRICTION),
      restitution: fromF32(entry.main.restitution(), RESTITUTION),
    };
  }

  held(): HeldState {
    const held: HeldState = { cannons: new Map(), marbles: new Set(), parts: new Set() };
    for (const { handle, cannonId, progress } of this.forces.held()) {
      const owner = this.ownerOfBody(handle);
      if (!owner) continue; // dispose() のあと
      if (!held.cannons.has(cannonId)) held.cannons.set(cannonId, progress); // 取り込んだ順なので、最初が最も古い
      if (owner.kind === 'marble') held.marbles.add(owner.index);
      else held.parts.add(owner.id);
    }
    return held;
  }

  /** 剛体のハンドルから持ち主（マーブルか部品）を引く。 */
  private ownerOfBody(handle: number): { kind: 'marble'; index: number } | { kind: 'part'; id: string } | undefined {
    for (const [index, entry] of this.marbles) if (entry.body.handle === handle) return { kind: 'marble', index };
    for (const [id, entry] of this.parts) if (entry.body.handle === handle) return { kind: 'part', id };
    return undefined;
  }

  // ---- 1ステップ ----

  step(): StepEvents {
    const events: StepEvents = { hits: [], goalEnters: [], launches: [] };
    this.forces.beforeStep();
    for (const entry of this.marbles.values()) {
      const v = entry.body.linvel();
      entry.speedBefore = Math.hypot(v.x, v.y);
    }
    this.world.step(this.queue);
    this.queue.drainCollisionEvents((h1, h2, started) => {
      if (started) this.collect(h1, h2, events);
    });
    events.launches = this.forces.takeLaunches();
    this.removeFallenParts();
    return events;
  }

  /** 接触開始1件を events に振り分ける。力部品のセンサーは相手が何でも ForceSystem へ、それ以外はマーブルと相手の組み合わせとして。 */
  private collect(h1: number, h2: number, events: StepEvents): void {
    const a = this.owners.get(h1);
    const b = this.owners.get(h2);
    if (!a || !b) return;
    const [sensor, entered] = a.kind === 'sensor' ? [a, b] : [b, a];
    if (sensor.kind === 'sensor') {
      const body = this.bodyOf(entered);
      if (body) this.forces.onSensorEnter(sensor.id, sensor.role, body);
      return;
    }
    const [marble, other] = a.kind === 'marble' ? [a, b] : [b, a];
    if (marble.kind !== 'marble') return;
    if (other.kind === 'goal') {
      events.goalEnters.push(marble.index);
    } else if (other.kind === 'part') {
      const entry = this.marbles.get(marble.index);
      if (entry) events.hits.push({ marble: marble.index, speed: entry.speedBefore });
    }
  }

  /** 持ち主の剛体。マーブルか部品だけ。 */
  private bodyOf(owner: ColliderOwner): RigidBody | undefined {
    if (owner.kind === 'marble') return this.marbles.get(owner.index)?.body;
    if (owner.kind === 'part') return this.parts.get(owner.id)?.body;
    return undefined;
  }

  /** コースの下へ落ちた自由部品を、剛体・アンカー・表の行ごと消す（REQ-PRT-13）。 */
  private removeFallenParts(): void {
    for (const [id, entry] of this.parts) {
      if (!entry.free || entry.body.translation().y <= this.partFloorY) continue;
      for (let i = 0; i < entry.body.numColliders(); i++) this.owners.delete(entry.body.collider(i).handle);
      this.forces.forget(entry.body);
      this.world.removeRigidBody(entry.body); // コライダーとジョイントも一緒に消える
      for (const anchor of entry.anchors) this.world.removeRigidBody(anchor);
      this.parts.delete(id);
    }
  }

  dispose(): void {
    this.queue.free();
    this.world.free();
    this.owners.clear();
    this.parts.clear();
    this.marbles.clear();
  }
}

/** Rapier は f32 で持つ。保存された値が intended を f32 にしたものと同じなら intended を返し、違えばエンジンの値をそのまま返す。 */
function fromF32(stored: number, intended: number): number {
  return stored === Math.fround(intended) ? intended : stored;
}

function poseOf(body: RigidBody): Pose {
  const t = body.translation();
  return { x: t.x, y: t.y, angle: body.rotation() };
}
