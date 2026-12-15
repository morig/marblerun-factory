import { SoundPlayer } from '../audio/sound';
import { initPhysics } from '../physics/rapier';
import { Autosaver } from '../storage/autosave';
import { IdbCourseRepository } from '../storage/repository';
import { detectAppEnv, shouldShowGuide } from './appEnv';
import { COPY } from './copy';
import { setDebug } from './debug';
import { createEditorScreen } from './editorScreen';
import { keepFullscreen, shouldKeepFullscreen } from './fullscreen';
import { showInstallGuide } from './installGuide';
import { captureInstallPrompt } from './installPrompt';
import { detectLang, setLanguage } from './lang';
import { createListScreen } from './listScreen';
import { registerPwa, requestPersistentStorage } from './pwa';
import { createRaceScreen } from './raceScreen';
import { Router, type AppContext } from './router';
import { makeThumbnail } from './thumbnail';
import './style.css';

/** 縦向きのとき style.css が全面に出す「スマホを よこむきに してね」（REQ-ENV-02）。 */
function mountRotateOverlay(): void {
  const overlay = document.createElement('div');
  overlay.className = 'rotate-overlay';
  const icon = document.createElement('div');
  icon.className = 'rotate-icon';
  icon.textContent = '📱';
  const text = document.createElement('div');
  text.textContent = COPY.rotate;
  overlay.append(icon, text);
  document.body.append(overlay);
}

async function main(): Promise<void> {
  // 言語は何かを描く前に決める。画面は文字を使うたびに COPY から読む（REQ-LNG-01, DES-23）
  setLanguage(detectLang(navigator.languages, location.search));
  // Chrome は起動のすぐ後にインストールの確認の準備を送ることがあるので、何かを待つ前に受け取る（DES-22）
  const env = detectAppEnv();
  const install = captureInstallPrompt();
  const root = document.getElementById('app');
  if (!root) throw new Error('#app not found');

  registerPwa();
  void requestPersistentStorage();
  await initPhysics();
  const repo = new IdbCourseRepository();
  const offerGuide = shouldShowGuide(env);
  let guide: { close(): void } | null = null;
  /** ホーム画面に追加の案内（REQ-APP-01）。開いている間は、もう一度開かない。 */
  const openGuide = (): void => {
    if (guide !== null) return;
    guide = showInstallGuide(document.body, {
      env,
      install,
      onPlayHere: () => {
        guide = null;
        // 「このまま あそぶ」のタップの中で全画面にする（Android のブラウザ。REQ-APP-05）
        if (shouldKeepFullscreen(env)) keepFullscreen();
      },
    });
  };
  const ctx: AppContext = {
    repo,
    autosaver: new Autosaver(repo, makeThumbnail),
    sound: new SoundPlayer(),
    ...(offerGuide ? { installGuide: openGuide } : {}),
  };
  setDebug('ctx', ctx);

  mountRotateOverlay();
  // 画面が隠れたら、保存待ちを今すぐ書き出す（タブを閉じる・アプリを切り替える前に）
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void ctx.autosaver.flush();
  });

  new Router(root, ctx, {
    list: createListScreen,
    editor: createEditorScreen,
    race: createRaceScreen,
  }).start();
  // スマホのブラウザで開いたら、開くたびに最初に案内を出す（覚えておかない。REQ-APP-01）
  if (offerGuide) openGuide();
}

void main();
