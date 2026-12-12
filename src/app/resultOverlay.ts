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

/**
 * レースの結果（DES-12, REQ-RAC-08）。「けっか」の下に、entries の順（ゴールした順位順 → 順位なし → 失格）で色の丸を並べ、
 * 「もういっかい」「なおす」を出す。root の上に全面で重ね、返した関数で取り除く。
 */
export function showResult(
  root: HTMLElement,
  entries: RaceResultEntry[],
  handlers: { again(): void; edit(): void },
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

  panel.append(title, list, actions);
  backdrop.append(panel);
  root.append(backdrop);
  return () => backdrop.remove();
}
