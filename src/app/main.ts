import { SoundPlayer } from '../audio/sound';
import { initPhysics } from '../physics/rapier';
import { Autosaver } from '../storage/autosave';
import { IdbCourseRepository } from '../storage/repository';
import { detectAppEnv, shouldShowGuide } from './appEnv';
import { COPY } from './copy';
import { setDebug } from './debug';
import { createEditorScreen } from './editorScreen';
import { keepFullscreen, shouldKeepFullscreen } from './fullscreen';
import { watchAppInstalled } from './appInstalled';
import { showInstallGuide } from './installGuide';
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
  // 起動のときに 1 回だけ判定する（DES-22）。メニューから入れ終わったことは、案内を開く前から見張る
  const env = detectAppEnv();
  const install = watchAppInstalled();
  const root = document.getElementById('app');
  if (!root) throw new Error('#app not found');

  registerPwa();
  void requestPersistentStorage();
  await initPhysics();
  const repo = new IdbCourseRepository();
  const ctx: AppContext = {
    repo,
    autosaver: new Autosaver(repo, makeThumbnail),
    sound: new SoundPlayer(),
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
  // スマホのブラウザで開いたら、開くたびに最初に案内を出す（覚えておかない。一覧から開き直すボタンはない。REQ-APP-01）
  if (shouldShowGuide(env)) {
    showInstallGuide(document.body, {
      env,
      install,
      // 「このまま あそぶ」のタップの中で全画面にする（Android のブラウザ。REQ-APP-05）
      onPlayHere: () => {
        if (shouldKeepFullscreen(env)) keepFullscreen();
      },
    });
  }
}

void main();
