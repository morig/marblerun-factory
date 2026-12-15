import type { AppEnv } from './appEnv';
import { GUIDE_COPY } from './guideCopy';
import type { InstallPrompt } from './installPrompt';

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
 * Android は Chrome の確認を出すボタン、iPhone は「先に追加する」手順と、ためしに作ったコースが引き継がれないこと、
 * それ以外はメニューの手順。「このまま あそぶ」（iPhone は「ためしに あそぶ」）で閉じて onPlayHere を呼ぶ。
 */
export function showInstallGuide(
  parent: HTMLElement,
  opts: { env: AppEnv; install: InstallPrompt; onPlayHere(): void },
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

  /** Android: 確認を出している間（押しの 2 重を防ぐ）と、入れ終えたか。 */
  let prompting = false;
  let accepted = false;

  function renderAndroid(): void {
    if (accepted || install.installed) {
      body.replaceChildren(paragraph(GUIDE_COPY.installed));
      return;
    }
    if (install.available || prompting) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn btn-primary install-guide-install';
      button.dataset.testid = 'install-button';
      button.textContent = GUIDE_COPY.installButton;
      button.disabled = prompting;
      button.addEventListener('click', () => void askChrome());
      body.replaceChildren(button);
      return;
    }
    body.replaceChildren(paragraph(GUIDE_COPY.androidMenu));
  }

  async function askChrome(): Promise<void> {
    if (prompting) return;
    prompting = true;
    renderAndroid();
    let outcome: Awaited<ReturnType<InstallPrompt['prompt']>> = 'unavailable';
    try {
      outcome = await install.prompt();
    } catch (e) {
      console.warn('install prompt failed', e);
    }
    prompting = false;
    accepted = outcome === 'accepted';
    renderAndroid();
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
