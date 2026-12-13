import { RECORD_VIDEO_KEY } from '../config';

/** 既定の保存先。localStorage に触るだけで例外になる環境（プライベートモードなど）があるので、null を返す。 */
function defaultStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * 「どうが」の ON/OFF（DES-21, REQ-RAC-12）。端末に覚えておく設定で、コースの保存ではないので CourseRepository は通さない。
 * 保存先がない・読めないときは OFF。'1' だけが ON。投げない。
 */
export function loadRecordVideo(storage?: Storage | null): boolean {
  try {
    return (storage === undefined ? defaultStorage() : storage)?.getItem(RECORD_VIDEO_KEY) === '1';
  } catch {
    return false;
  }
}

/** 「どうが」の ON/OFF を '1' / '0' で覚える。保存先がない・書けないときは何もしない（次に開くと OFF）。投げない。 */
export function saveRecordVideo(on: boolean, storage?: Storage | null): void {
  try {
    (storage === undefined ? defaultStorage() : storage)?.setItem(RECORD_VIDEO_KEY, on ? '1' : '0');
  } catch {
    // 書けない環境: 設定が残らないだけ
  }
}
