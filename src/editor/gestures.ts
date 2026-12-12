import { DRAG_THRESHOLD_PX, HANDLE_HIT_PX, PART_HIT_TOLERANCE_PX } from '../config';
import { findPart } from '../model/course';
import { localToWorld, pointInPart, topmostPartAt } from '../model/geometry';
import type { Course, Vec2 } from '../model/types';
import { isMarker } from '../physics/query';
import { handlePositions, type HandleId } from '../render/handles';
import { screenToWorld, viewScale, worldToScreen, type CameraView, type Viewport } from '../render/view';
import type { Selection } from './store';

/** 指が触れたもの（DES-11）。 */
export type HitTarget =
  | { kind: 'handle'; handle: HandleId; partId: string }
  | { kind: 'nail'; partId: string; index: number }
  | { kind: 'part'; partId: string }
  | { kind: 'empty' };

/** Pointer Events の1回分の標本。座標は canvas の CSS px。 */
export interface PointerSample {
  type: 'down' | 'move' | 'up' | 'cancel';
  id: number;
  x: number;
  y: number;
}

/** pinch の scale・dx・dy は前回の pinch からの増分。cx・cy は今の2本の指の中点（px）。 */
export type GestureIntent =
  | { type: 'tap'; target: HitTarget }
  | { type: 'dragStart' | 'dragMove' | 'dragEnd'; target: HitTarget; x: number; y: number }
  | { type: 'dragCancel'; target: HitTarget }
  | { type: 'pinch'; scale: number; cx: number; cy: number; dx: number; dy: number };

type Mode =
  | { kind: 'idle' }
  /** 1本の指。target は down の位置で1度だけ決める。 */
  | { kind: 'press'; id: number; down: Vec2; at: Vec2; target: HitTarget; dragging: boolean }
  /** 2本の指。gap は前回の指の間隔（0 でない最後の値）、mid は前回の中点。 */
  | { kind: 'pinch'; fingers: Map<number, Vec2>; gap: number; mid: Vec2 }
  /** ピンチのあと。指がすべて離れるまで何も出さない。 */
  | { kind: 'spent' };

function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function midpoint(a: Vec2, b: Vec2): Vec2 {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/**
 * 指の標本を、タップ・ドラッグ・ピンチの意図にする純粋な認識器（DES-11, REQ-EDT-03）。
 * 何に触れたかは down のときに1度だけ hitTest で決め、その押し始めの間は変えない。
 * 6px（DRAG_THRESHOLD_PX）より大きく動くまではタップ扱い。ドラッグ中に2本目の指が触れたらドラッグを取り消してピンチにする。
 * ピンチのあとは、指がすべて離れるまで何も出さない。3本目以降の指は無視する。
 */
export class GestureRecognizer {
  private mode: Mode = { kind: 'idle' };
  /** 今触れている指すべて（無視する指も含む。すべて離れたら次の押し始めを受け付ける）。 */
  private readonly down = new Set<number>();

  constructor(private readonly hitTest: (x: number, y: number) => HitTarget) {}

  handle(s: PointerSample): GestureIntent[] {
    switch (s.type) {
      case 'down': {
        // 離れたことを知らせずに同じ指がまた触れた（イベントの取りこぼし）: その指の cancel として扱ってから、新しく押し始める。
        const lost = this.down.has(s.id) ? this.lift({ ...s, type: 'cancel' }) : [];
        return [...lost, ...this.onDown(s)];
      }
      case 'move':
        return this.down.has(s.id) ? this.onMove(s) : [];
      case 'up':
      case 'cancel':
        return this.down.has(s.id) ? this.lift(s) : [];
    }
  }

  /**
   * すべての指を忘れて、最初の状態に戻す（画面が隠れた・フォーカスを失った・縦向きになったとき）。
   * ドラッグの途中なら dragCancel を返す。忘れた指のその後の move・up は無視される。
   */
  reset(): GestureIntent[] {
    const mode = this.mode;
    this.mode = { kind: 'idle' };
    this.down.clear();
    return mode.kind === 'press' && mode.dragging ? [{ type: 'dragCancel', target: mode.target }] : [];
  }

  /** down 済みの指の up または cancel。 */
  private lift(s: PointerSample): GestureIntent[] {
    this.down.delete(s.id);
    const out = this.onLift(s);
    if (this.down.size === 0) this.mode = { kind: 'idle' };
    return out;
  }

  private onDown(s: PointerSample): GestureIntent[] {
    this.down.add(s.id);
    const mode = this.mode;
    const at = { x: s.x, y: s.y };
    if (mode.kind === 'idle') {
      this.mode = { kind: 'press', id: s.id, down: at, at, target: this.hitTest(s.x, s.y), dragging: false };
      return [];
    }
    if (mode.kind !== 'press') return []; // 3本目以降、ピンチのあとの指
    // 2本目: 基準は、この瞬間の2本の指の位置。
    const fingers = new Map<number, Vec2>([[mode.id, mode.at], [s.id, at]]);
    this.mode = { kind: 'pinch', fingers, gap: distance(mode.at, at), mid: midpoint(mode.at, at) };
    return mode.dragging ? [{ type: 'dragCancel', target: mode.target }] : [];
  }

  private onMove(s: PointerSample): GestureIntent[] {
    const mode = this.mode;
    const at = { x: s.x, y: s.y };
    if (mode.kind === 'press' && mode.id === s.id) {
      mode.at = at;
      if (mode.dragging) return [{ type: 'dragMove', target: mode.target, x: s.x, y: s.y }];
      if (distance(mode.down, at) <= DRAG_THRESHOLD_PX) return [];
      mode.dragging = true;
      return [
        { type: 'dragStart', target: mode.target, x: mode.down.x, y: mode.down.y },
        { type: 'dragMove', target: mode.target, x: s.x, y: s.y },
      ];
    }
    if (mode.kind === 'pinch' && mode.fingers.has(s.id)) {
      mode.fingers.set(s.id, at);
      const [a, b] = [...mode.fingers.values()];
      const gap = distance(a, b);
      const mid = midpoint(a, b);
      // 指が重なっている（間隔 0）ときは割れないので、拡大縮小なしにして、0 でない最後の間隔を基準に残す。
      const scale = mode.gap > 0 && gap > 0 ? gap / mode.gap : 1;
      const intent: GestureIntent = { type: 'pinch', scale, cx: mid.x, cy: mid.y, dx: mid.x - mode.mid.x, dy: mid.y - mode.mid.y };
      if (gap > 0) mode.gap = gap;
      mode.mid = mid;
      return [intent];
    }
    return [];
  }

  /** up または cancel（down 済みの指だけ来る）。 */
  private onLift(s: PointerSample): GestureIntent[] {
    const mode = this.mode;
    if (mode.kind === 'press' && mode.id === s.id) {
      if (s.type === 'cancel') return mode.dragging ? [{ type: 'dragCancel', target: mode.target }] : [];
      if (mode.dragging) return [{ type: 'dragEnd', target: mode.target, x: s.x, y: s.y }];
      return [{ type: 'tap', target: mode.target }];
    }
    if (mode.kind === 'pinch' && mode.fingers.has(s.id)) this.mode = { kind: 'spent' };
    return [];
  }
}

/** ハンドルがまったく同じ近さのときの順（DES-11: 🗑 → ↻ → 四すみ）。 */
const HANDLE_TIE_ORDER: readonly HandleId[] = ['trash', 'rotate', 'nw', 'ne', 'sw', 'se'];

/**
 * 指（画面座標 p）が何に触れたか。優先順は、選択中の部品のハンドル → くぎ → 部品 → 何もない所（DES-11, AG-01）。
 * ハンドルとくぎは画面上の HANDLE_HIT_PX 以内。部品は輪郭から PART_HIT_TOLERANCE_PX 以内（世界座標の u に直して測る）。
 * ハンドル（🗑・↻・四すみ）は1つの優先度で、複数が範囲に入るときは指にいちばん近いものを選ぶ。🗑 は右上の角から約 40px
 * しかなく、順番だけで決めると、角を引っぱるつもりの指が 🗑 に取られて部品を消してしまうため。まったく同じ近さのときだけ
 * 🗑 → ↻ → 四すみの順。
 * ハンドルが範囲に入っていて、指が選択中の部品の輪郭の中（許容 0）にあるときは、部品の中心も「動かす」候補として同じ段で
 * 近さを比べる（数 px の部品は四すみの範囲に覆われて、それだけでは動かせなくなるため）。ハンドルが範囲になければ、
 * 選択中の部品の上でも、くぎ → 部品の順に調べる（部品の中ほどのくぎを、選択したままでも引っぱれる）。
 * スタート・ゴールは動かすだけなので、ハンドルを持たない。くぎも近いものが勝ち、選択の有無によらずどの部品のものも対象。
 */
export function hitTestEditor(
  course: Course,
  selection: Selection | null,
  view: CameraView,
  vp: Viewport,
  p: Vec2,
): HitTarget {
  const selected = selection?.kind === 'part' ? findPart(course, selection.partId) : undefined;
  if (selected && !isMarker(selected)) {
    const positions = handlePositions(selected, view, vp);
    let best: HitTarget | undefined;
    let bestDistance = Infinity;
    for (const id of HANDLE_TIE_ORDER) {
      const d = distance(positions[id], p);
      if (d <= HANDLE_HIT_PX && d < bestDistance) {
        best = { kind: 'handle', handle: id, partId: selected.id };
        bestDistance = d;
      }
    }
    if (best && pointInPart(selected, screenToWorld(p, view, vp), 0)) {
      if (distance(worldToScreen(selected, view, vp), p) < bestDistance) best = { kind: 'part', partId: selected.id };
    }
    if (best) return best;
  }

  let nail: HitTarget | undefined;
  let nailDistance = Infinity;
  // 後ろの部品ほど上に描かれるので、後ろから見る。同じ近さなら上のものが勝つ。
  for (let i = course.parts.length - 1; i >= 0; i--) {
    const part = course.parts[i];
    if (part.kind !== 'shape') continue;
    for (let index = 0; index < part.nails.length; index++) {
      const d = distance(worldToScreen(localToWorld(part, part.nails[index]), view, vp), p);
      if (d <= HANDLE_HIT_PX && d < nailDistance) {
        nail = { kind: 'nail', partId: part.id, index };
        nailDistance = d;
      }
    }
  }
  if (nail) return nail;

  const hit = topmostPartAt(
    course.parts,
    screenToWorld(p, view, vp),
    PART_HIT_TOLERANCE_PX / viewScale(view, vp),
  );
  return hit ? { kind: 'part', partId: hit.id } : { kind: 'empty' };
}
