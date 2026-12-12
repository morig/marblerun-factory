import { AUTOSAVE_DELAY_MS } from '../config';
import type { Course } from '../model/types';
import type { CourseRepository } from './repository';

/**
 * 自動保存（DES-17）。変更から delayMs 後に、最後のコースだけをまとめて保存する。
 * 保存のたびにサムネイルを作り直す。flush() は待たずに今すぐ保存する（画面が隠れたとき）。
 * 保存に失敗しても例外は投げない。次の schedule で最新のコースをまた保存する。
 */
export class Autosaver {
  private readonly repo: CourseRepository;
  private readonly makeThumbnail: (course: Course) => string | undefined;
  private readonly delayMs: number;
  private pending: Course | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** 保存を1件ずつ順に行うための、直前の保存の完了待ち。 */
  private tail: Promise<void> = Promise.resolve();

  constructor(
    repo: CourseRepository,
    makeThumbnail: (course: Course) => string | undefined,
    delayMs: number = AUTOSAVE_DELAY_MS,
  ) {
    this.repo = repo;
    this.makeThumbnail = makeThumbnail;
    this.delayMs = delayMs;
  }

  schedule(course: Course): void {
    // 別のコースの保存待ちが残っていたら、捨てずに先に保存する（アプリ全体で1つの Autosaver を使うため）
    if (this.pending !== null && this.pending.id !== course.id) void this.save();
    this.pending = course;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.save(), this.delayMs);
  }

  /** 保存待ちのコースを今すぐ保存し、保存が終わったら解決する。待ちがなければ何もしない。 */
  flush(): Promise<void> {
    return this.save();
  }

  private save(): Promise<void> {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const course = this.pending;
    this.pending = null;
    if (course === null) return this.tail;
    let thumbnail: string | undefined;
    try {
      thumbnail = this.makeThumbnail(course);
    } catch {
      thumbnail = undefined; // サムネイルが作れなくても、コースは保存する
    }
    this.tail = this.tail
      .then(() => this.repo.put(course, thumbnail))
      .catch((e: unknown) => console.warn('autosave failed', e));
    return this.tail;
  }
}
