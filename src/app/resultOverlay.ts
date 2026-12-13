import type { RaceResultEntry } from '../sim/raceSim';
import { COPY } from './copy';

function button(className: string, label: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = className;
  b.textContent = label;
  b.addEventListener('click', onClick);
  return b;
}

/** 結果の1行: ゴールした順位の数字（順位なし・失格は数字なし）と、マーブルの色の丸。順位なし・失格は灰色の行（style.css）。 */
function resultRow(entry: RaceResultEntry): HTMLElement {
  const row = document.createElement('div');
  row.className = 'result-row';
  row.dataset.testid = 'result-row';
  row.dataset.status = entry.status;
  row.dataset.color = entry.color;
  const rank = document.createElement('span');
  rank.className = 'result-rank';
  if (entry.status === 'finished' && entry.rank !== null) rank.textContent = String(entry.rank);
  const dot = document.createElement('span');
  dot.className = 'result-dot';
  dot.style.background = entry.color;
  row.append(rank, dot);
  return row;
}

/** 記録した動画。ready は記録が終わったときの動画（捨てた・失敗したときは null）、save は端末への保存。 */
export interface ResultVideo {
  ready: Promise<Blob | null>;
  save(blob: Blob): Promise<void>;
}

/**
 * 「どうがを ほぞん」（DES-12, REQ-RAC-14）。動画ができるまでは「どうがを じゅんびちゅう」と薄く出して押せず（結果のあとの 2 秒の記録と、
 * 端末が動画を仕上げる時間。改訂3）、できたら「どうがを ほぞん」にして押せるようにする。記録に失敗したら消す。
 * 何回でも押せるが、保存が終わる（共有の画面が閉じる・失敗する）までの押しは無視する（素早い 2 度押しで共有の画面が重なり、
 * 2 度目が失敗してダウンロードになるのを防ぐ）。共有の画面（iPhone）は押した操作の中でしか開けないので、
 * できた動画を手元に持っておき、押したらすぐ（同じ操作の中で）save を呼ぶ。
 */
function saveButton(video: ResultVideo): HTMLButtonElement {
  let blob: Blob | null = null;
  let saving = false;
  const b = button('btn result-btn', COPY.preparingVideo, () => {
    if (blob === null || saving) return;
    saving = true;
    video.save(blob).then(
      () => {
        saving = false;
      },
      (e: unknown) => {
        saving = false;
        console.warn('save video failed', e);
      },
    );
  });
  b.dataset.testid = 'save-video';
  b.disabled = true;
  void video.ready.then(
    (ready) => {
      if (ready === null) b.remove();
      else {
        blob = ready;
        // 文字が短くなっても幅は変えない（となりの「もういっかい」「なおす」が、押そうとした指の先で動かないように）
        b.style.minWidth = `${b.getBoundingClientRect().width}px`;
        b.textContent = COPY.saveVideo;
        b.disabled = false;
      }
    },
    () => b.remove(),
  );
  return b;
}

/**
 * レースの結果（DES-12, REQ-RAC-08, REQ-RAC-14）。「けっか」の下に、entries の順（ゴールした順位順 → 順位なし → 失格）で色の丸を並べ、
 * 「もういっかい」「なおす」、動画を記録したレースなら「どうがを ほぞん」を出す。root の上に全面で重ね、返した関数で取り除く。
 */
export function showResult(
  root: HTMLElement,
  entries: RaceResultEntry[],
  handlers: { again(): void; edit(): void },
  video?: ResultVideo,
): () => void {
  const backdrop = document.createElement('div');
  backdrop.className = 'result-backdrop';
  const panel = document.createElement('div');
  panel.className = 'result-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', 'result-title');

  const title = document.createElement('h2');
  title.id = 'result-title';
  title.className = 'result-title';
  title.textContent = COPY.result;

  const list = document.createElement('div');
  list.className = 'result-list';
  list.append(...entries.map(resultRow));

  // 押したあとは、続けて押されても2度働かない（もういっかい → レースを作り直す、なおす → 画面を移る）
  let used = false;
  const once = (handler: () => void) => (): void => {
    if (used) return;
    used = true;
    handler();
  };
  const actions = document.createElement('div');
  actions.className = 'result-actions';
  const again = button('btn btn-primary result-btn', COPY.again, once(handlers.again));
  const edit = button('btn result-btn', COPY.edit, once(handlers.edit));
  actions.append(again, edit);
  if (video) actions.append(saveButton(video));

  panel.append(title, list, actions);
  backdrop.append(panel);
  root.append(backdrop);
  return () => backdrop.remove();
}
