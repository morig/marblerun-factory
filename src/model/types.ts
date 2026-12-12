export type Vec2 = { x: number; y: number };

/** 中心位置と角度（ラジアン、時計回りが正）。 */
export interface Pose {
  x: number;
  y: number;
  angle: number;
}

export type ShapeKind = 'rect' | 'circle' | 'triangle';
export type Mobility = 'fixed' | 'free';
export type ForceKind = 'spring' | 'cannon' | 'fan';

interface PartCommon extends Pose {
  id: string;
  w: number;
  h: number;
}

/** nails はローカル座標。free のときだけ使う。 */
export interface ShapePart extends PartCommon {
  kind: 'shape';
  shape: ShapeKind;
  mobility: Mobility;
  nails: Vec2[];
}

/** 力部品。常に固定。 */
export interface ForcePart extends PartCommon {
  kind: ForceKind;
}

export interface MarkerPart extends PartCommon {
  kind: 'start' | 'goal';
}

export type Part = ShapePart | ForcePart | MarkerPart;

export interface Course {
  schemaVersion: 1;
  id: string;
  seq: number;
  width: number;
  height: number;
  parts: Part[];
  createdAt: number;
  updatedAt: number;
}

export type PartTemplate =
  | { kind: 'shape'; shape: ShapeKind; mobility: Mobility }
  | { kind: ForceKind };
