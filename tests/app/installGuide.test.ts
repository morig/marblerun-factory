// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppEnv } from '../../src/app/appEnv';
import { GUIDE_COPY, GUIDE_COPY_EN, GUIDE_COPY_JA } from '../../src/app/guideCopy';
import { setLanguage } from '../../src/app/lang';
import { showInstallGuide } from '../../src/app/installGuide';
import { captureInstallPrompt } from '../../src/app/installPrompt';

const ANDROID: AppEnv = { platform: 'android', phone: true, installed: false };
const IOS: AppEnv = { platform: 'ios', phone: true, installed: false };
const OTHER: AppEnv = { platform: 'other', phone: true, installed: false };

/** Chrome's beforeinstallprompt, answering `outcome`. */
function promptEvent(outcome: 'accepted' | 'dismissed') {
  const event = new Event('beforeinstallprompt', { cancelable: true });
  const prompt = vi.fn(async () => undefined);
  Object.assign(event, { prompt, userChoice: Promise.resolve({ outcome, platform: 'web' }) });
  return { event, prompt };
}

function open(env: AppEnv) {
  const win = new EventTarget();
  const install = captureInstallPrompt(win as unknown as Window);
  const onPlayHere = vi.fn();
  const parent = document.createElement('div');
  document.body.append(parent);
  const send = (outcome: 'accepted' | 'dismissed') => {
    const p = promptEvent(outcome);
    win.dispatchEvent(p.event);
    return p.prompt;
  };
  const show = () => showInstallGuide(parent, { env, install, onPlayHere });
  return { win, install, onPlayHere, parent, send, show };
}

const guide = () => document.querySelector<HTMLElement>('[data-testid="install-guide"]');
const installButton = () => document.querySelector<HTMLButtonElement>('[data-testid="install-button"]');
const buttonByText = (text: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === text) ?? null;
/** Lets the prompt's promises settle. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  setLanguage('ja');
  document.body.replaceChildren();
});

describe('showInstallGuide (DES-22)', () => {
  it('[REQ-APP-01] opens as a dialog for parents', () => {
    const { show } = open(IOS);
    show();
    const g = guide();
    expect(g).not.toBeNull();
    expect(g!.getAttribute('role')).toBe('dialog');
    expect(g!.getAttribute('aria-modal')).toBe('true');
    expect(g!.textContent).toContain(GUIDE_COPY.forParents);
    expect(g!.textContent).toContain(GUIDE_COPY.iosTitle);
  });

  it('[REQ-APP-02] on Android one button asks Chrome to install, then says to open it from the home screen', async () => {
    const { send, show } = open(ANDROID);
    const prompt = send('accepted');
    show();
    expect(installButton()!.textContent).toBe(GUIDE_COPY.installButton);
    installButton()!.click();
    await settle();
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(installButton()).toBeNull();
    expect(guide()!.textContent).toContain(GUIDE_COPY.installed);
  });

  it('[REQ-APP-02] if the person cancels, the guide stays and shows the menu steps', async () => {
    const { send, show } = open(ANDROID);
    send('dismissed');
    show();
    installButton()!.click();
    await settle();
    expect(guide()).not.toBeNull();
    expect(installButton()).toBeNull();
    expect(guide()!.textContent).toContain(GUIDE_COPY.androidMenu);
  });

  it('[REQ-APP-02] without a prompt it shows the menu steps, and a prompt that arrives later brings the button', () => {
    const { send, show } = open(ANDROID);
    show();
    expect(installButton()).toBeNull();
    expect(guide()!.textContent).toContain(GUIDE_COPY.androidMenu);
    send('accepted');
    expect(installButton()).not.toBeNull();
    expect(guide()!.textContent).not.toContain(GUIDE_COPY.androidMenu);
  });

  it('[REQ-APP-02] when the app gets installed while the guide is open, it says to open it from the home screen', () => {
    const { win, show } = open(ANDROID);
    show();
    win.dispatchEvent(new Event('appinstalled'));
    expect(guide()!.textContent).toContain(GUIDE_COPY.installed);
  });

  it('[REQ-APP-03] on iPhone it asks to add first, shows the steps up to opening the icon, and that trial courses do not move', () => {
    const { show } = open(IOS);
    show();
    const steps = [...document.querySelectorAll('[data-testid="install-steps"] li')];
    expect(guide()!.textContent).toContain(GUIDE_COPY.iosTitle);
    expect(steps.map((li) => li.textContent)).toEqual(GUIDE_COPY.iosSteps);
    expect(steps[0]!.querySelector('svg')).not.toBeNull();
    expect(document.querySelector('[data-testid="install-note"]')!.textContent).toBe(GUIDE_COPY.iosNote);
    expect(installButton()).toBeNull();
  });

  it('[REQ-APP-01] another phone gets the browser menu step', () => {
    const { show } = open(OTHER);
    show();
    expect(guide()!.textContent).toContain(GUIDE_COPY.otherMenu);
    expect(document.querySelector('[data-testid="install-steps"]')).toBeNull();
  });

  it.each([
    ['Android', ANDROID, 'このまま あそぶ'],
    ['iPhone', IOS, 'ためしに あそぶ'],
  ])('[REQ-APP-01] on %s the play button closes the guide and lets the child play', (_name, env, label) => {
    const { onPlayHere, show } = open(env);
    show();
    buttonByText(label)!.click();
    expect(guide()).toBeNull();
    expect(onPlayHere).toHaveBeenCalledTimes(1);
  });

  it('[REQ-APP-01] close removes the guide and stops listening to the prompt', () => {
    const { send, show } = open(ANDROID);
    const handle = show();
    handle.close();
    expect(guide()).toBeNull();
    expect(() => send('accepted')).not.toThrow();
    expect(installButton()).toBeNull();
  });

  it('[REQ-APP-04] the guide speaks to parents in ordinary Japanese, word for word', () => {
    expect(GUIDE_COPY_JA).toEqual({
      openButton: 'ホーム画面に追加',
      forParents: 'おうちの方へ',
      title: 'ホーム画面に追加すると、全画面で遊べます',
      installButton: 'ホーム画面に追加',
      installed: '追加しました。ホーム画面の「まーぶるらん」から開いてください',
      androidMenu: 'Chrome の右上の ︙ から「ホーム画面に追加」または「アプリをインストール」を押してください',
      iosSteps: [
        '共有ボタンを押します（画面の上か下にあります。見当たらなければ「…」を押します）',
        '「ホーム画面に追加」を押します',
        '右上の「追加」を押します',
        'ホーム画面の「まーぶるらん」を開いて遊びます',
      ],
      iosTitle: '遊ぶ前に、ホーム画面に追加してください',
      iosNote: 'ためしに作ったコースは、引き継がれません。',
      iosPlayHere: 'ためしに あそぶ',
      otherMenu: 'ブラウザのメニューから「ホーム画面に追加」を押してください',
      playHere: 'このまま あそぶ',
    });
  });

  it('[REQ-LNG-03] the English guide, word for word', () => {
    expect(GUIDE_COPY_EN).toEqual({
      openButton: 'Add to Home Screen',
      forParents: 'For parents',
      title: 'Add to your home screen to play full screen',
      installButton: 'Add to Home Screen',
      installed: 'Added! Open "Marble Run" from your home screen',
      androidMenu: 'In Chrome, tap ⋮ at the top right, then "Add to Home screen" or "Install app"',
      iosTitle: 'Add this to your Home Screen before you play',
      iosSteps: [
        'Tap the Share button (at the top or bottom of the screen; if you can\'t see it, tap "...")',
        'Tap "Add to Home Screen"',
        'Tap "Add" at the top right',
        'Open "Marble Run" from your Home Screen and play',
      ],
      iosNote: 'Courses made while trying it out will not carry over.',
      otherMenu: 'Open your browser menu and tap "Add to Home Screen"',
      playHere: 'Play in the browser',
      iosPlayHere: 'Try it out',
    });
  });

  it('[REQ-LNG-03] on an English device the iPhone guide reads in English', () => {
    setLanguage('en');
    const { show } = open(IOS);
    show();
    expect(guide()!.textContent).toContain('For parents');
    expect(guide()!.textContent).toContain(GUIDE_COPY_EN.iosTitle);
    const steps = [...document.querySelectorAll('[data-testid="install-steps"] li')].map((li) => li.textContent);
    expect(steps).toEqual(GUIDE_COPY_EN.iosSteps);
    expect(document.querySelector('[data-testid="install-note"]')!.textContent).toBe(GUIDE_COPY_EN.iosNote);
    expect(buttonByText('Try it out')).not.toBeNull();
  });
});
