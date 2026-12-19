import { createStore, delMany, entries, get, set, setMany, type UseStore } from 'idb-keyval';
import { CourseParseError, parseCourse } from '../model/course';
import type { Course } from '../model/types';

/** コース一覧の1件。サムネイルは data URL で、まだなければ null。 */
export interface CourseListItem {
  id: string;
  seq: number;
  updatedAt: number;
  thumbnail: string | null;
}

/** コースの保存先。アプリは保存をすべてこのインターフェース経由で行う（REQ-TEC-03）。 */
export interface CourseRepository {
  /** 更新日時の新しい順（同じなら seq の大きい順）。壊れたデータは含めない。 */
  list(): Promise<CourseListItem[]>;
  /** 見つからない・壊れているときは null。 */
  get(id: string): Promise<Course | null>;
  /** thumbnail を省くと、保存済みのサムネイルはそのまま残る。parseCourse に通らないコースは CourseParseError で reject し、何も書かない。 */
  put(course: Course, thumbnail?: string): Promise<void>;
  /** サムネイルだけを書く（コース本体は書かない。一覧での作り直しが、編集中のコースを古い版で上書きしないように）。 */
  putThumbnail(id: string, thumbnail: string): Promise<void>;
  remove(id: string): Promise<void>;
  /** 次の新しいコースの番号。有効なコースの seq の最大値 + 1、1つもなければ 1。 */
  nextSeq(): Promise<number>;
}

const COURSE_PREFIX = 'course:';
/**
 * サムネイルの形を変えるたびに、前の形のものと区別するためにキーを変えた（改訂7で横長 `thumb:` → 縦長 `thumb-tall:`、
 * 改訂8で正方形 `thumb-square:`）。前のキーは読まず、そのコースのサムネイルを書くとき・コースを消すときに消す。
 */
const THUMB_PREFIX = 'thumb-square:';
const OLD_THUMB_PREFIXES = ['thumb:', 'thumb-tall:'];
const STORE_NAME = 'kv';

const courseKey = (id: string): string => `${COURSE_PREFIX}${id}`;
const thumbKey = (id: string): string => `${THUMB_PREFIX}${id}`;
const oldThumbKeys = (id: string): string[] => OLD_THUMB_PREFIXES.map((prefix) => `${prefix}${id}`);

/** 壊れた・古い形式のデータは null（一覧から外れるだけで、アプリは止まらない。REQ-TEC-08）。 */
function tryParse(data: unknown): Course | null {
  try {
    return parseCourse(data);
  } catch (e) {
    if (e instanceof CourseParseError) return null;
    throw e;
  }
}

/** IndexedDB（idb-keyval）に保存する。キーは `course:<id>` と `thumb-square:<id>`。 */
export class IdbCourseRepository implements CourseRepository {
  private readonly store: UseStore;

  constructor(dbName = 'marblerun') {
    this.store = createStore(dbName, STORE_NAME);
  }

  async list(): Promise<CourseListItem[]> {
    const all = await entries<string, unknown>(this.store);
    const thumbs = new Map<string, unknown>();
    for (const [key, value] of all) {
      if (typeof key === 'string' && key.startsWith(THUMB_PREFIX)) thumbs.set(key.slice(THUMB_PREFIX.length), value);
    }
    const items: CourseListItem[] = [];
    for (const [key, value] of all) {
      if (typeof key !== 'string' || !key.startsWith(COURSE_PREFIX)) continue;
      const course = tryParse(value);
      if (!course) continue;
      const thumb = thumbs.get(course.id);
      items.push({
        id: course.id,
        seq: course.seq,
        updatedAt: course.updatedAt,
        thumbnail: typeof thumb === 'string' ? thumb : null,
      });
    }
    return items.sort((a, b) => b.updatedAt - a.updatedAt || b.seq - a.seq);
  }

  async get(id: string): Promise<Course | null> {
    const data = await get<unknown>(courseKey(id), this.store);
    return data === undefined ? null : tryParse(data);
  }

  async put(course: Course, thumbnail?: string): Promise<void> {
    // 読み戻せないデータは書かない（書くと一覧から消える）。直前の有効な版とサムネイルを残す。
    // JSON を通して、保存データとして読み戻される形をそのまま検証する。CourseParseError で reject する。
    parseCourse(JSON.parse(JSON.stringify(course)));
    if (thumbnail === undefined) {
      await set(courseKey(course.id), course, this.store);
    } else {
      await setMany([[courseKey(course.id), course], [thumbKey(course.id), thumbnail]], this.store);
      await delMany(oldThumbKeys(course.id), this.store);
    }
  }

  async putThumbnail(id: string, thumbnail: string): Promise<void> {
    await set(thumbKey(id), thumbnail, this.store);
    await delMany(oldThumbKeys(id), this.store);
  }

  async remove(id: string): Promise<void> {
    await delMany([courseKey(id), thumbKey(id), ...oldThumbKeys(id)], this.store);
  }

  async nextSeq(): Promise<number> {
    const items = await this.list();
    return items.reduce((max, item) => Math.max(max, item.seq), 0) + 1;
  }
}

/**
 * 端末に「消さないで」と頼む（DES-17。起動時に1回）。許可されたら true。
 * 非対応・拒否・失敗のときは false を返し、決して例外を投げない。
 */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) === true;
  } catch {
    return false;
  }
}
