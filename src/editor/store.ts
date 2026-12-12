import { UNDO_LIMIT } from '../config';
import { findPart } from '../model/course';
import { pointInPart, worldToLocal } from '../model/geometry';
import type { Course, Part, ShapePart, Vec2 } from '../model/types';
import { isMarker } from '../physics/query';
import { computeGhosts, type Ghost } from '../sim/ghosts';
import { placeNail, placePart } from './placement';

export type Selection = { kind: 'part'; partId: string } | { kind: 'nail'; partId: string; index: number };

export type EditCommand =
  | { type: 'add'; part: Part }
  | { type: 'update'; part: Part }
  | { type: 'delete'; partId: string }
  | { type: 'addNail'; point: Vec2 }
  | { type: 'moveNail'; partId: string; index: number; point: Vec2 }
  | { type: 'deleteNail'; partId: string; index: number };

type Rejection = 'overlap' | 'protected' | 'no-free-part' | 'not-found' | 'mobility-change';
export type ApplyResult = { ok: true } | { ok: false; reason: Rejection };

/** 命令が作る新しい部品の並び。拒否ならその理由。 */
type Change = { ok: true; parts: Part[] } | { ok: false; reason: Rejection };

/**
 * コース・選択・ゴーストを持つ編集ストア（DES-10）。
 * コースは命令（apply）でだけ変わる。成功したら履歴に積み、ゴーストを計算し直し、保存を依頼し、購読者に知らせる。
 * 拒否された命令は何も変えない。部品の姿勢を動かすのは命令だけで、ゴーストの計算は動かさない（REQ-EDT-05）。
 */
export class EditorStore {
  selection: Selection | null = null;

  private current: Course;
  private currentGhosts: Ghost[];
  private readonly history: Course[] = [];
  private readonly listeners = new Set<() => void>();

  constructor(course: Course, private readonly deps: { onSave(course: Course): void }) {
    this.current = course;
    this.currentGhosts = computeGhosts(course);
  }

  get course(): Course {
    return this.current;
  }

  get ghosts(): Ghost[] {
    return this.currentGhosts;
  }

  apply(cmd: EditCommand): ApplyResult {
    const change = changeFor(this.current, cmd);
    if (!change.ok) return { ok: false, reason: change.reason };
    const previous = this.current;
    this.commit({ ...previous, parts: change.parts, updatedAt: Date.now() }, cmd);
    this.history.push(previous);
    if (this.history.length > UNDO_LIMIT) this.history.shift();
    this.announce();
    return { ok: true };
  }

  undo(): boolean {
    const previous = this.history.at(-1);
    if (!previous) return false;
    this.commit({ ...previous, updatedAt: Date.now() });
    this.history.pop();
    this.announce();
    return true;
  }

  canUndo(): boolean {
    return this.history.length > 0;
  }

  subscribe(listener: () => void): () => void {
    const entry = (): void => listener(); // 同じ関数を2回登録しても、片方ずつ外せるように
    this.listeners.add(entry);
    return () => {
      this.listeners.delete(entry);
    };
  }

  /** 新しいコースに切り替える。ゴースト計算が失敗しても、ここまでは何も変わっていない。 */
  private commit(next: Course, cmd?: EditCommand): void {
    this.currentGhosts = computeGhosts(next);
    this.current = next;
    if (this.selection && !stillSelectable(this.selection, next, cmd)) this.selection = null;
  }

  private announce(): void {
    this.deps.onSave(this.current);
    for (const listener of [...this.listeners]) listener();
  }
}

const reject = (reason: Rejection): Change => ({ ok: false, reason });

function changeFor(course: Course, cmd: EditCommand): Change {
  switch (cmd.type) {
    case 'add':
      return addPart(course, cmd.part);
    case 'update':
      return updatePart(course, cmd.part);
    case 'delete':
      return deletePart(course, cmd.partId);
    case 'addNail':
      return addNail(course, cmd.point);
    case 'moveNail':
      return moveNail(course, cmd.partId, cmd.index, cmd.point);
    case 'deleteNail':
      return deleteNail(course, cmd.partId, cmd.index);
  }
}

function addPart(course: Course, candidate: Part): Change {
  const placed = placePart(course, candidate);
  return placed.ok ? { ok: true, parts: [...course.parts, placed.part] } : reject(placed.reason);
}

/** 種類・形・動くかどうかは変えられない（REQ-PRT-01）。スタート・ゴールは位置だけ変えられる（REQ-PRT-09, 10）。 */
function updatePart(course: Course, part: Part): Change {
  const existing = findPart(course, part.id);
  if (!existing) return reject('not-found');
  if (changesIdentity(existing, part)) return reject('mobility-change');
  const candidate = isMarker(existing) ? { ...existing, x: part.x, y: part.y } : part;
  const placed = placePart(course, candidate);
  return placed.ok ? replaced(course, placed.part) : reject(placed.reason);
}

function deletePart(course: Course, partId: string): Change {
  const part = findPart(course, partId);
  if (!part) return reject('not-found');
  if (isMarker(part)) return reject('protected');
  return { ok: true, parts: course.parts.filter((p) => p.id !== partId) };
}

function addNail(course: Course, point: Vec2): Change {
  const placed = placeNail(course, point);
  if (!placed.ok) return reject(placed.reason);
  const part = findPart(course, placed.partId);
  if (part?.kind !== 'shape') return reject('not-found');
  return replaced(course, { ...part, nails: [...part.nails, placed.local] });
}

/** くぎは同じ部品の内側にだけ動かせる。 */
function moveNail(course: Course, partId: string, index: number, point: Vec2): Change {
  const part = nailedPart(course, partId, index);
  if (!part) return reject('not-found');
  if (!pointInPart(part, point, 0)) return reject('no-free-part');
  const local = worldToLocal(part, point);
  return replaced(course, { ...part, nails: part.nails.map((nail, i) => (i === index ? local : nail)) });
}

function deleteNail(course: Course, partId: string, index: number): Change {
  const part = nailedPart(course, partId, index);
  if (!part) return reject('not-found');
  return replaced(course, { ...part, nails: part.nails.filter((_, i) => i !== index) });
}

function replaced(course: Course, part: Part): Change {
  return { ok: true, parts: course.parts.map((p) => (p.id === part.id ? part : p)) };
}

function changesIdentity(existing: Part, part: Part): boolean {
  if (existing.kind !== part.kind) return true;
  return existing.kind === 'shape' && part.kind === 'shape' && (existing.shape !== part.shape || existing.mobility !== part.mobility);
}

/** index 番目のくぎを持つ形部品。部品がない・くぎがない・index が範囲外なら undefined。 */
function nailedPart(course: Course, partId: string, index: number): ShapePart | undefined {
  const part = findPart(course, partId);
  if (part?.kind !== 'shape') return undefined;
  return Number.isInteger(index) && index >= 0 && index < part.nails.length ? part : undefined;
}

/**
 * 選択が指す部品・くぎが、変更の後も同じものとして残っているか。
 * くぎを消すと、それより後ろのくぎは番号が1つ繰り上がるので、同じ部品でその番号以降を選んでいたら外す。
 */
function stillSelectable(selection: Selection, course: Course, cmd?: EditCommand): boolean {
  const part = findPart(course, selection.partId);
  if (!part) return false;
  if (selection.kind === 'part') return true;
  if (part.kind !== 'shape' || selection.index >= part.nails.length) return false;
  const shifted = cmd?.type === 'deleteNail' && cmd.partId === selection.partId && selection.index >= cmd.index;
  return !shifted;
}
