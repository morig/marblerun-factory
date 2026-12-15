/**
 * アプリがどこで開かれたか（DES-22）。案内（REQ-APP-01）・全画面（REQ-APP-05）を動かすかは、この判定だけで決める。
 * 将来ストアアプリで包んだら、ここで installed とすれば案内と全画面が止まる（REQ-TEC-03）。
 */
export type Platform = 'ios' | 'android' | 'other';

export interface AppEnv {
  platform: Platform;
  /** 指で触る端末（`(pointer: coarse)`。saveVideo.ts と同じ判定）。 */
  phone: boolean;
  /** ホーム画面版として開かれた。 */
  installed: boolean;
}

/** detectAppEnv が読む、ブラウザの情報（テストで差し替える入口）。 */
export interface EnvSource {
  userAgent: string;
  maxTouchPoints: number;
  /** iOS のホーム画面版で true（`navigator.standalone`）。 */
  standalone?: boolean;
  matchMedia(query: string): { matches: boolean };
}

function browserSource(): EnvSource {
  const nav = navigator as Navigator & { standalone?: boolean };
  return {
    userAgent: nav.userAgent,
    maxTouchPoints: nav.maxTouchPoints ?? 0,
    standalone: nav.standalone,
    matchMedia: (query) => (typeof matchMedia === 'function' ? matchMedia(query) : { matches: false }),
  };
}

function platformOf(src: EnvSource): Platform {
  // iPadOS の Safari は Mac と名乗るので、指で触れるかで見分ける
  if (/iPhone|iPad|iPod/.test(src.userAgent) || (/Macintosh/.test(src.userAgent) && src.maxTouchPoints > 1)) return 'ios';
  if (/Android/.test(src.userAgent)) return 'android';
  return 'other';
}

/**
 * 起動のときに 1 回だけ呼ぶ。ブラウザの中で全画面にしても `(display-mode: fullscreen)` になるので、
 * 全画面にした後に判定し直すと、ブラウザなのにホーム画面版と取り違える。
 */
export function detectAppEnv(src: EnvSource = browserSource()): AppEnv {
  return {
    platform: platformOf(src),
    phone: src.matchMedia('(pointer: coarse)').matches,
    installed:
      src.standalone === true ||
      src.matchMedia('(display-mode: standalone)').matches ||
      src.matchMedia('(display-mode: fullscreen)').matches,
  };
}

/** スマホのブラウザで開いたときだけ、ホーム画面に追加の案内を出す（REQ-APP-01）。 */
export function shouldShowGuide(env: AppEnv): boolean {
  return env.phone && !env.installed;
}
