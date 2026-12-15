/** Chrome の beforeinstallprompt（標準の型にない）。 */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** Android の Chrome のインストールの確認（REQ-APP-02, DES-22）。 */
export interface InstallPrompt {
  /** 確認を出せる（beforeinstallprompt を受け取って、まだ使っていない）。 */
  readonly available: boolean;
  /** このページを開いている間に、アプリが入った（appinstalled）。 */
  readonly installed: boolean;
  /** 確認を出す。押した操作の中で呼ぶこと。1 つの準備は 1 回しか使えない。 */
  prompt(): Promise<'accepted' | 'dismissed' | 'unavailable'>;
  /** available・installed が変わったら呼ぶ。返り値で外す。 */
  subscribe(listener: () => void): () => void;
}

/**
 * beforeinstallprompt を受け取って取っておく。Chrome は起動のすぐ後に送ることがあるので、
 * main.ts の一番最初（物理の読み込みを待つ前）に呼ぶ。
 */
export function captureInstallPrompt(win: Window = window): InstallPrompt {
  let pending: BeforeInstallPromptEvent | null = null;
  let installed = false;
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of [...listeners]) listener();
  };

  win.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault(); // Chrome 自身の小さな帯は出さず、案内のボタンから出す
    pending = event as BeforeInstallPromptEvent;
    notify();
  });
  win.addEventListener('appinstalled', () => {
    installed = true;
    pending = null;
    notify();
  });

  return {
    get available() {
      return pending !== null;
    },
    get installed() {
      return installed;
    },
    async prompt() {
      const event = pending;
      if (event === null) return 'unavailable';
      pending = null;
      notify();
      await event.prompt();
      return (await event.userChoice).outcome;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
