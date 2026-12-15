import type { AppEnv } from './appEnv';

/** keepFullscreen が頼る、ブラウザの全画面の機能（テストで差し替える入口）。 */
export interface FullscreenHost {
  readonly fullscreenElement: Element | null;
  requestFullscreen(): Promise<void>;
  lockLandscape(): Promise<void>;
  addEventListener(type: 'fullscreenchange' | 'pointerup', listener: () => void, options?: AddEventListenerOptions): void;
}

/**
 * ブラウザの中で全画面にし続けるのは Android のブラウザだけ（REQ-APP-05, DES-22）。Android のホーム画面版は
 * マニフェストの display_override で初めから全画面、iPhone のブラウザは動画のほかは全画面にできない。
 */
export function shouldKeepFullscreen(env: AppEnv): boolean {
  return env.platform === 'android' && !env.installed;
}

let browser: FullscreenHost | undefined;

function browserHost(): FullscreenHost {
  browser ??= {
    get fullscreenElement() {
      return document.fullscreenElement;
    },
    requestFullscreen: () => document.documentElement.requestFullscreen({ navigationUI: 'hide' }),
    lockLandscape: async () => {
      // lock は TypeScript の型にないことがあり、対応しないブラウザもある
      const orientation = screen.orientation as ScreenOrientation & { lock?(orientation: string): Promise<void> };
      await orientation.lock?.('landscape');
    },
    addEventListener: (type, listener, options) => document.addEventListener(type, listener, options),
  };
  return browser;
}

const kept = new WeakSet<FullscreenHost>();

/**
 * 全画面にして、横向きに固定する。全画面から抜けたら（戻るのジェスチャーなど）、次に画面に触れたときに 1 回求め直す。
 * 全画面は指の操作の中でしか求められないので、「このまま あそぶ」のタップの中で呼ぶ。2 回目からは何もしない。
 * 対応しないブラウザでは、何も起きないだけ（知らせない）。
 */
export function keepFullscreen(host: FullscreenHost = browserHost()): void {
  if (kept.has(host)) return;
  kept.add(host);
  /** 全画面でない間に、次の指の操作で求め直すか。 */
  let armed = false;

  const request = (): void => {
    let pending: Promise<void>;
    try {
      pending = host.requestFullscreen();
    } catch (e) {
      pending = Promise.reject(e); // requestFullscreen がないブラウザ
    }
    pending.then(
      () => host.lockLandscape().catch(() => undefined),
      () => {
        armed = true; // 断られたら、次に触れたときにもう一度
      },
    );
  };

  host.addEventListener('fullscreenchange', () => {
    if (host.fullscreenElement === null) armed = true;
  });
  host.addEventListener(
    'pointerup',
    () => {
      if (!armed) return;
      armed = false;
      request();
    },
    { capture: true },
  );
  request();
}
