/** BackGuard が使う window の部分（テストで差し替える入口）。 */
export interface GuardWindow {
  history: Pick<History, 'state' | 'length' | 'pushState' | 'replaceState'>;
  addEventListener(type: 'popstate' | 'pointerup', listener: (e: Event) => void, options?: AddEventListenerOptions): void;
  removeEventListener(type: 'popstate' | 'pointerup', listener: (e: Event) => void, options?: AddEventListenerOptions): void;
}

const GUARD_STATE = { marblerunGuard: true } as const;

function isGuard(state: unknown): boolean {
  return typeof state === 'object' && state !== null && (state as { marblerunGuard?: unknown }).marblerunGuard === true;
}

/**
 * 端末やブラウザの「戻る」（Android の戻るジェスチャー・戻るボタン、iPhone Safari の左端からのスワイプ）を受け止めて、
 * 画面を変えない（REQ-APP-06, DES-22）。今の画面の上に印の履歴（`{ marblerunGuard: true }`）を 1 つ積んでおき、
 * 戻るでそれが消えたら URL を今の画面に書き戻す。印は次に画面に触れたときに積み直す。Chrome は、触れずに積んだ履歴を
 * 「戻る」で飛ばすので、積むのは必ず指の操作（pointerup）の中にする。触れずに 2 回続けて戻ると、2 回目は受け止められない。
 * ハッシュの書き換え（スクリプトやアドレス欄）でも popstate が来るが、そのときは履歴が 1 つ増えているので「戻る」とは
 * 見分けられる（その画面はルーターの hashchange が出す）。戻った直後で、まだ触れていない間の書き換えは見分けられない。
 */
export class BackGuard {
  private readonly win: GuardWindow;
  private readonly currentHash: () => string;
  /** 今いる履歴が印か。 */
  private guarded = false;
  /** 最後に見た履歴の数。popstate のときに増えていれば、戻るではなく新しい移動。 */
  private known: number;

  constructor(win: GuardWindow, currentHash: () => string) {
    this.win = win;
    this.currentHash = currentHash;
    this.known = win.history.length;
  }

  start(): void {
    // 再読み込み（アプリの自動更新、端末が戻したタブ）では、印の履歴の上で開くことがある。その下の履歴は前のページの
    // もので、戻るとページを読み直してしまう。印を消して、次に触れたときにこのページで積み直す
    if (isGuard(this.win.history.state)) this.win.history.replaceState(null, '', this.currentHash());
    this.guarded = false;
    this.win.addEventListener('pointerup', this.onTouch, { capture: true });
    this.win.addEventListener('popstate', this.onPopState);
  }

  stop(): void {
    this.win.removeEventListener('pointerup', this.onTouch, { capture: true });
    this.win.removeEventListener('popstate', this.onPopState);
  }

  private readonly onTouch = (): void => {
    if (this.guarded) return;
    this.win.history.pushState(GUARD_STATE, '', this.currentHash());
    this.guarded = true;
    this.known = this.win.history.length;
  };

  private readonly onPopState = (event: Event): void => {
    const grew = this.win.history.length > this.known;
    this.known = this.win.history.length;
    if (isGuard((event as PopStateEvent).state)) {
      this.guarded = true; // 進むで印に戻った
      return;
    }
    if (grew) {
      this.guarded = false; // ハッシュの書き換えで新しい履歴ができた。画面はルーターが出し、次に触れたとき印を積む
      return;
    }
    // 戻るで印が消えた: 画面はそのまま、URL を今の画面に書き戻す
    this.guarded = false;
    this.win.history.replaceState(null, '', this.currentHash());
  };
}
