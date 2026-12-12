import { ROTATE_HANDLE_OFFSET_PX, SELECTION_MIN_HALF_PX, SELECTION_PAD_PX, TRASH_OFFSET_PX } from '../config';
import type { Part, Vec2 } from '../model/types';
import { viewScale, worldToScreen, type CameraView, type Viewport } from './view';

export type HandleId = 'nw' | 'ne' | 'sw' | 'se' | 'rotate' | 'trash';

/**
 * 選択中の部品のハンドルの画面座標（CSS px）。描画と当たり判定の両方が使う（DES-11, DES-15）。
 *
 * 選択枠は部品のローカルの矩形（w × h）を各辺 SELECTION_PAD_PX だけ広げたもので、部品といっしょに回る。
 * 軸ごとに、半分の大きさは SELECTION_MIN_HALF_PX を下回らない（小さい部品の四すみが指で押し分けられるように。大きい部品はそのまま）。
 * 四すみは枠の角（nw = ローカルの左上、ne = 右上、sw = 左下、se = 右下）。
 * rotate は枠の上辺中央からローカルの上向きに ROTATE_HANDLE_OFFSET_PX。
 * trash は ne からローカルの右上へ TRASH_OFFSET_PX ずつ（枠の外側）。ローカルで測るので、どの角度でも
 * ↻ や四すみとの位置関係が変わらず、まちがって押しにくい。
 */
export function handlePositions(part: Part, view: CameraView, vp: Viewport): Record<HandleId, Vec2> {
  const centre = worldToScreen(part, view, vp);
  const scale = viewScale(view, vp);
  const halfW = Math.max((part.w / 2) * scale + SELECTION_PAD_PX, SELECTION_MIN_HALF_PX);
  const halfH = Math.max((part.h / 2) * scale + SELECTION_PAD_PX, SELECTION_MIN_HALF_PX);
  const cos = Math.cos(part.angle);
  const sin = Math.sin(part.angle);
  const at = (x: number, y: number): Vec2 => ({
    x: centre.x + cos * x - sin * y,
    y: centre.y + sin * x + cos * y,
  });
  return {
    nw: at(-halfW, -halfH),
    ne: at(halfW, -halfH),
    sw: at(-halfW, halfH),
    se: at(halfW, halfH),
    rotate: at(0, -halfH - ROTATE_HANDLE_OFFSET_PX),
    trash: at(halfW + TRASH_OFFSET_PX, -halfH - TRASH_OFFSET_PX),
  };
}
