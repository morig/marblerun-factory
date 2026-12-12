import { SoundPlayer } from '../audio/sound';
import { initPhysics } from '../physics/rapier';
import { Autosaver } from '../storage/autosave';
import { IdbCourseRepository } from '../storage/repository';
import { COPY } from './copy';
import { setDebug } from './debug';
import { createEditorScreen } from './editorScreen';
import { createListScreen } from './listScreen';
import { registerPwa, requestPersistentStorage } from './pwa';
import { createRaceScreen } from './raceScreen';
import { Router, type AppContext } from './router';
import { makeThumbnail } from './thumbnail';
import './style.css';

/** 縦向きのとき style.css が全面に出す「よこに してね」（REQ-ENV-02）。 */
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
  const root = document.getElementById('app');
  if (!root) throw new Error('#app not found');

  registerPwa();
  void requestPersistentStorage();
  await initPhysics();
  const repo = new IdbCourseRepository();
  const ctx: AppContext = { repo, autosaver: new Autosaver(repo, makeThumbnail), sound: new SoundPlayer() };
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
}

void main();
