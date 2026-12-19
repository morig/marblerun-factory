import type { AppEnv } from './appEnv';
import type { AppInstalled } from './appInstalled';
import { GUIDE_COPY } from './guideCopy';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** iPhone の共有ボタンの絵（四角から上向きの矢印）。 */
function shareIcon(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'install-share-icon');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of ['M8 9H6v12h12V9h-2', 'M12 15V3', 'M8 7l4-4 4 4']) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

function paragraph(text: string, testid?: string): HTMLParagraphElement {
  const p = document.createElement('p');
  p.className = 'install-guide-text';
  if (testid !== undefined) p.dataset.testid = testid;
  p.textContent = text;
  return p;
}

/**
 * ホーム画面に追加の案内（REQ-APP-01〜04, DES-22）。おうちの方向けで、文字は GUIDE_COPY から入れる。
 * Android は Chrome のメニューから追加する手順（追加のボタンは置かない。改訂9）で、入れ終わったら「アイコンから開いて」に替える。
 * iPhone は「先に追加する」手順と、ためしに作ったコースが引き継がれないこと、それ以外はメニューの手順。
 * 「このまま あそぶ」（iPhone は「ためしに あそぶ」）で閉じて onPlayHere を呼ぶ。
 */
export function showInstallGuide(
  parent: HTMLElement,
  opts: { env: AppEnv; install: AppInstalled; onPlayHere(): void },
): { close(): void } {
  const { env, install } = opts;

  const backdrop = document.createElement('div');
  backdrop.className = 'install-guide-backdrop';
  const box = document.createElement('div');
  box.className = 'install-guide';
  box.dataset.testid = 'install-guide';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-labelledby', 'install-guide-title');

  const forParents = document.createElement('p');
  forParents.className = 'install-guide-for';
  forParents.textContent = GUIDE_COPY.forParents;
  const title = document.createElement('h2');
  title.id = 'install-guide-title';
  title.className = 'install-guide-title';
  title.textContent = env.platform === 'ios' ? GUIDE_COPY.iosTitle : GUIDE_COPY.title;
  const body = document.createElement('div');
  body.className = 'install-guide-body';

  const play = document.createElement('button');
  play.type = 'button';
  play.className = 'btn btn-primary install-guide-play';
  // iPhone でブラウザのまま作ったコースはホーム画面版に出ないので、「ためし」と呼ぶ
  play.textContent = env.platform === 'ios' ? GUIDE_COPY.iosPlayHere : GUIDE_COPY.playHere;

  function renderAndroid(): void {
    body.replaceChildren(paragraph(install.installed ? GUIDE_COPY.installed : GUIDE_COPY.androidMenu));
  }

  function renderIos(): void {
    const steps = document.createElement('ol');
    steps.className = 'install-guide-steps';
    steps.dataset.testid = 'install-steps';
    GUIDE_COPY.iosSteps.forEach((text, i) => {
      const li = document.createElement('li');
      if (i === 0) li.append(shareIcon());
      li.append(text);
      steps.append(li);
    });
    const note = paragraph(GUIDE_COPY.iosNote, 'install-note');
    note.classList.add('install-guide-note');
    body.replaceChildren(steps, note);
  }

  let unsubscribe: (() => void) | null = null;
  if (env.platform === 'android') {
    renderAndroid();
    unsubscribe = install.subscribe(renderAndroid);
  } else if (env.platform === 'ios') {
    renderIos();
  } else {
    body.replaceChildren(paragraph(GUIDE_COPY.otherMenu));
  }

  function close(): void {
    unsubscribe?.();
    unsubscribe = null;
    backdrop.remove();
  }

  play.addEventListener('click', () => {
    close();
    opts.onPlayHere();
  });

  box.append(forParents, title, body, play);
  backdrop.append(box);
  parent.append(backdrop);
  return { close };
}
