import { DOWNLOAD_REVOKE_MS } from '../config';

/** saveVideo が頼る、ブラウザの機能（テストで差し替える入口）。canShare・share がなければ共有はしない。 */
export interface SaveEnv {
  /** 指で触る端末（`(pointer: coarse)`）か。そうでなければ（PC）ダウンロードする。 */
  coarsePointer: boolean;
  canShare?(data: ShareData): boolean;
  share?(data: ShareData): Promise<void>;
  /** ファイルとして保存する（ダウンロード）。 */
  download(blob: Blob, fileName: string): void;
}

/** ブラウザの本物。navigator の関数は navigator につないで使う（外すと Illegal invocation になる）。 */
function browserEnv(): SaveEnv {
  const nav = typeof navigator === 'undefined' ? undefined : navigator;
  return {
    coarsePointer: typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches,
    canShare: typeof nav?.canShare === 'function' ? nav.canShare.bind(nav) : undefined,
    share: typeof nav?.share === 'function' ? nav.share.bind(nav) : undefined,
    download: downloadFile,
  };
}

/** `<a download>` をクリックして保存する。object URL はすぐには取り消さない（ダウンロードが始まる前に消えることがある）。 */
function downloadFile(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.append(anchor);
  anchor.click();
  setTimeout(() => {
    anchor.remove();
    URL.revokeObjectURL(url);
  }, DOWNLOAD_REVOKE_MS);
}

/**
 * 共有の画面を閉じた（AbortError）か、別の共有の画面がすでに開いている（InvalidStateError。WebKit は共有の最中の 2 度目の share() をこう断る）か。
 * どちらも、ダウンロードではなく何もしない。
 */
function isCancel(error: unknown): boolean {
  const name = typeof error === 'object' && error !== null ? (error as { name?: unknown }).name : undefined;
  return name === 'AbortError' || name === 'InvalidStateError';
}

/**
 * 動画を端末に保存する（DES-21, REQ-RAC-14）。指で触る端末でファイルの共有ができれば共有の画面を開く（iPhone は「ビデオを保存」で写真へ）。
 * キャンセルされたら（共有の画面がすでに開いていて断られたときも）何もしない。共有に失敗したときや、PC（マウス）では、fileName でダウンロードする。
 * 共有の画面は、ボタンを押した操作の中でしか開けないので、押したらすぐに呼ぶこと。ダウンロードに失敗したときは reject する。
 */
export async function saveVideo(blob: Blob, fileName: string, env: Partial<SaveEnv> = {}): Promise<void> {
  const { coarsePointer, canShare, share, download } = { ...browserEnv(), ...env };
  if (coarsePointer && canShare && share) {
    try {
      // 共有の画面は codecs 付きの形式（video/mp4;codecs=...）を断ることがあるので、形式だけにする
      const file = new File([blob], fileName, { type: blob.type.split(';')[0] });
      const data: ShareData = { files: [file] };
      if (canShare(data)) {
        await share(data);
        return;
      }
    } catch (error) {
      if (isCancel(error)) return;
    }
  }
  download(blob, fileName);
}
