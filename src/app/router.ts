import type { SoundPlayer } from '../audio/sound';
import type { Autosaver } from '../storage/autosave';
import type { CourseRepository } from '../storage/repository';
import { BackGuard } from './backGuard';

/** URL ハッシュ: `#/`（一覧）、`#/edit/<id>`、`#/race/<id>`。 */
export type Route =
  | { name: 'list' }
  | { name: 'editor'; courseId: string }
  | { name: 'race'; courseId: string };

/** 画面。mount で root に自分の DOM を足し、unmount で片づける（タイマーやリスナーも）。 */
export interface Screen {
  mount(root: HTMLElement): void;
  unmount(): void;
}

export interface AppContext {
  repo: CourseRepository;
  autosaver: Autosaver;
  /** 音（DES-16）。unlock() は「はしらせる」「もういっかい」のタップの中で呼ぶ。 */
  sound: SoundPlayer;
  /** ホーム画面に追加の案内を開く（DES-22, REQ-APP-01）。スマホのブラウザで開いたときだけある。 */
  installGuide?: () => void;
}

export interface ScreenFactories {
  list(ctx: AppContext, router: Router): Screen;
  editor(ctx: AppContext, router: Router, courseId: string): Screen;
  race(ctx: AppContext, router: Router, courseId: string): Screen;
}

const LIST_HASH = '#/';
const EDIT_PREFIX = '#/edit/';
const RACE_PREFIX = '#/race/';

export function routeToHash(route: Route): string {
  switch (route.name) {
    case 'list':
      return LIST_HASH;
    case 'editor':
      return `${EDIT_PREFIX}${encodeURIComponent(route.courseId)}`;
    case 'race':
      return `${RACE_PREFIX}${encodeURIComponent(route.courseId)}`;
  }
}

/** 空・未知・壊れたハッシュは一覧にする。 */
export function parseRoute(hash: string): Route {
  for (const [prefix, name] of [[EDIT_PREFIX, 'editor'], [RACE_PREFIX, 'race']] as const) {
    if (!hash.startsWith(prefix)) continue;
    const encoded = hash.slice(prefix.length);
    if (encoded === '' || encoded.includes('/')) return { name: 'list' };
    try {
      return { name, courseId: decodeURIComponent(encoded) };
    } catch {
      return { name: 'list' }; // 壊れた %エスケープ
    }
  }
  return { name: 'list' };
}

/**
 * ハッシュで画面を切り替える。存在しないコースの画面は開かず、一覧へ戻す。
 * 画面を移っても履歴は足さない（URL は書き換える）。端末やブラウザの「戻る」は BackGuard が受け止める（REQ-APP-06）。
 */
export class Router {
  private readonly root: HTMLElement;
  private readonly ctx: AppContext;
  private readonly factories: ScreenFactories;
  private current: Screen | null = null;
  /** 最後の切り替えの番号。コースの存在確認を待つ間に別の切り替えが来たら、古いほうを捨てる。 */
  private navigation = 0;
  /** 今の画面（最後に出すと決めた画面）。 */
  private route: Route | null = null;

  constructor(root: HTMLElement, ctx: AppContext, factories: ScreenFactories) {
    this.root = root;
    this.ctx = ctx;
    this.factories = factories;
  }

  /** 画面を移る。履歴は足さずに今の履歴の URL を書き換える（BackGuard の印はそのまま）。同じ画面へ移ると出し直す。 */
  go(route: Route): void {
    history.replaceState(history.state, '', routeToHash(route));
    void this.show(route);
  }

  start(): void {
    // URL を手で書き換えたとき。今の画面と同じなら何もしない（BackGuard が戻るで URL を書き戻したときに、レースをやり直さない）
    window.addEventListener('hashchange', () => {
      const next = parseRoute(location.hash);
      if (this.route !== null && routeToHash(next) === routeToHash(this.route)) return;
      void this.show(next);
    });
    new BackGuard(window, () => routeToHash(this.route ?? parseRoute(location.hash))).start();
    void this.show(parseRoute(location.hash));
  }

  private async show(route: Route): Promise<void> {
    const navigation = ++this.navigation;
    this.route = route;
    if (route.name !== 'list') {
      const exists = await this.courseExists(route.courseId);
      if (navigation !== this.navigation) return;
      if (!exists) {
        this.go({ name: 'list' }); // 履歴は書き換えるだけなので、戻るで存在しない画面へは戻らない
        return;
      }
    }
    this.current?.unmount();
    this.current = null;
    this.root.replaceChildren();
    const screen = this.create(route);
    this.current = screen;
    screen.mount(this.root);
  }

  private async courseExists(id: string): Promise<boolean> {
    try {
      return (await this.ctx.repo.get(id)) !== null;
    } catch (e) {
      console.warn('course lookup failed', e);
      return false;
    }
  }

  private create(route: Route): Screen {
    switch (route.name) {
      case 'list':
        return this.factories.list(this.ctx, this);
      case 'editor':
        return this.factories.editor(this.ctx, this, route.courseId);
      case 'race':
        return this.factories.race(this.ctx, this, route.courseId);
    }
  }
}
