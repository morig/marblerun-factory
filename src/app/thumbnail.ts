import { THUMB_H, THUMB_W } from '../config';
import type { Course } from '../model/types';
import { renderThumbnail } from '../render/renderer';

/** 一覧用のサムネイル（JPEG の data URL）。Canvas が使えないときは undefined（コースの保存は止めない）。 */
export function makeThumbnail(course: Course): string | undefined {
  try {
    return renderThumbnail(course, THUMB_W, THUMB_H);
  } catch {
    return undefined;
  }
}
