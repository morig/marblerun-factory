/** このページを開いている間に、アプリがホーム画面に入ったか（REQ-APP-02, DES-22）。 */
export interface AppInstalled {
  /** このページを開いている間に、アプリが入った（appinstalled）。 */
  readonly installed: boolean;
  /** installed が変わったら呼ぶ。返り値で外す。 */
  subscribe(listener: () => void): () => void;
}

/**
 * Chrome の appinstalled（メニューから入れ終わったとき）を見張る。
 * beforeinstallprompt は受け取らない: Chrome が確認を出せるのはページで 1 回以上タップし、30 秒以上見たあとだけで、
 * 開いたときに最初に出す案内のボタンにはできない（改訂9）。受け取らないので、Chrome 自身の追加の表示はそのまま出る。
 */
export function watchAppInstalled(win: Window = window): AppInstalled {
  let installed = false;
  const listeners = new Set<() => void>();

  win.addEventListener('appinstalled', () => {
    installed = true;
    for (const listener of [...listeners]) listener();
  });

  return {
    get installed() {
      return installed;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
