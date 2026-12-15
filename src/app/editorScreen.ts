import { LOOK, TILE_ICON } from '../config';
import { EditorController, markTile, type TrayItem } from '../editor/controller';
import { EditorStore } from '../editor/store';
import { createPart } from '../model/course';
import type { Course } from '../model/types';
import { canRecord } from '../race/recorder';
import { Renderer } from '../render/renderer';
import { COLORS, createTextures, drawPartBody } from '../render/textures';
import { loadRecordVideo, saveRecordVideo } from '../storage/prefs';
import { COPY } from './copy';
import { setDebug } from './debug';
import type { AppContext, Route, Router, Screen } from './router';

type TileName = 'rect' | 'circle' | 'triangle' | 'nail' | 'spring' | 'cannon' | 'fan';

interface TrayTab {
  /** タブの名前の COPY のキー。文字は描くときに読む（言語が変わるため。REQ-LNG-02）。 */
  labelKey: 'tabFixed' | 'tabFree' | 'tabForce';
  /** タブの色（style.css）。うごかない＝石、うごく＝木、ちから＝赤。 */
  tone: 'fixed' | 'free' | 'force';
  tiles: TrayItem[];
}

/** トレイのタブとタイル（DES-12, REQ-EDT-02）。 */
const TRAY: readonly TrayTab[] = [
  {
    labelKey: 'tabFixed',
    tone: 'fixed',
    tiles: [
      { kind: 'shape', shape: 'rect', mobility: 'fixed' },
      { kind: 'shape', shape: 'circle', mobility: 'fixed' },
      { kind: 'shape', shape: 'triangle', mobility: 'fixed' },
    ],
  },
  {
    labelKey: 'tabFree',
    tone: 'free',
    tiles: [
      { kind: 'shape', shape: 'rect', mobility: 'free' },
      { kind: 'shape', shape: 'circle', mobility: 'free' },
      { kind: 'shape', shape: 'triangle', mobility: 'free' },
      { kind: 'nail' },
    ],
  },
  { labelKey: 'tabForce', tone: 'force', tiles: [{ kind: 'spring' }, { kind: 'cannon' }, { kind: 'fan' }] },
];

function tileName(item: TrayItem): TileName {
  return item.kind === 'shape' ? item.shape : item.kind;
}

/** タイルの絵（PNG の data URL）。部品はコースに描くのと同じ絵柄で、既定の大きさのものを枠に収める。 */
function tileIcon(item: TrayItem): string | null {
  const dpr = window.devicePixelRatio || 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(TILE_ICON.w * dpr);
  canvas.height = Math.round(TILE_ICON.h * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, canvas.width / 2, canvas.height / 2);
  if (item.kind === 'nail') {
    ctx.fillStyle = COLORS.nailOuter;
    ctx.beginPath();
    ctx.arc(0, 0, TILE_ICON.nailPx, 0, 2 * Math.PI);
    ctx.fill();
    ctx.fillStyle = COLORS.nailInner;
    ctx.beginPath();
    ctx.arc(0, 0, TILE_ICON.nailPx * LOOK.nail.innerRatio, 0, 2 * Math.PI);
    ctx.fill();
  } else {
    const part = createPart(item, { x: 0, y: 0 }, 'tile');
    const scale = Math.min((TILE_ICON.w * TILE_ICON.fill) / part.w, (TILE_ICON.h * TILE_ICON.fill) / part.h);
    ctx.scale(scale, scale);
    drawPartBody(ctx, part, createTextures(ctx), scale);
  }
  return canvas.toDataURL();
}

/** 左の列のボタン。名前（aria-label）は COPY。showLabel ならアイコンの下に名前も書く。 */
function columnButton(className: string, label: string, icon: string, showLabel: boolean): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = className;
  b.setAttribute('aria-label', label);
  const i = document.createElement('span');
  i.className = 'editor-btn-icon';
  i.textContent = icon;
  b.append(i);
  if (showLabel) {
    const text = document.createElement('span');
    text.className = 'editor-btn-label';
    text.textContent = label;
    b.append(text);
  }
  return b;
}

/**
 * 「● どうが」（DES-12, REQ-RAC-12）。押すたびに動画記録の ON/OFF が切り替わり、端末に覚える。
 * ON は赤い ●（class is-on）と「とる」、OFF は灰色の ○ と「とらない」（「どうが」の下の文字）。状態は aria-pressed でも伝える
 * （名前は「どうが」のまま）。
 */
function videoToggle(): HTMLButtonElement {
  const b = columnButton('btn editor-btn editor-video', COPY.video, '○', true);
  b.dataset.testid = 'video-toggle';
  const icon = b.querySelector('.editor-btn-icon') as HTMLElement;
  const state = document.createElement('span');
  state.className = 'editor-btn-label editor-video-state';
  state.setAttribute('aria-hidden', 'true'); // 読み上げは aria-pressed が伝える
  b.append(state);
  const show = (on: boolean): void => {
    b.setAttribute('aria-pressed', String(on));
    b.classList.toggle('is-on', on);
    icon.textContent = on ? '●' : '○';
    state.textContent = on ? COPY.videoOn : COPY.videoOff;
  };
  let on = loadRecordVideo();
  show(on);
  b.addEventListener('click', () => {
    on = !on;
    saveRecordVideo(on);
    show(on);
  });
  return b;
}

function tile(item: TrayItem): HTMLButtonElement {
  const name = tileName(item);
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'tile';
  b.dataset.testid = `tile-${name}`;
  const icon = document.createElement('span');
  icon.className = 'tile-icon';
  const src = tileIcon(item);
  if (src !== null) {
    const img = document.createElement('img');
    img.src = src;
    img.alt = '';
    img.draggable = false;
    img.style.width = `${TILE_ICON.w}px`;
    img.style.height = `${TILE_ICON.h}px`;
    icon.append(img);
  }
  const label = document.createElement('span');
  label.className = 'tile-label';
  label.textContent = COPY[name];
  b.append(icon, label);
  markTile(b, item);
  return b;
}

/**
 * 右の列のトレイ。上にタブ、その下に選んだタブのタイルを縦に並べる（ほかのタブのタイルは DOM に置かない）。
 * locked() の間はタブを押しても切り替えない（引き出し中のタイルを DOM から外すと、その指を見失うため）。
 */
function buildTray(tray: HTMLElement, locked: () => boolean): void {
  const tabs = document.createElement('div');
  tabs.className = 'tray-tabs';
  tabs.setAttribute('role', 'tablist');
  const panel = document.createElement('div');
  panel.className = 'tray-tiles';
  panel.setAttribute('role', 'tabpanel');
  const tiles = TRAY.map((t) => t.tiles.map(tile));
  const buttons = TRAY.map((t, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tray-tab';
    b.setAttribute('role', 'tab');
    b.dataset.tone = t.tone;
    b.textContent = COPY[t.labelKey];
    b.addEventListener('click', () => {
      if (!locked()) show(i);
    });
    return b;
  });

  function show(index: number): void {
    buttons.forEach((b, i) => {
      b.setAttribute('aria-selected', String(i === index));
      b.tabIndex = i === index ? 0 : -1;
    });
    panel.dataset.tone = TRAY[index].tone;
    panel.replaceChildren(...tiles[index]);
  }

  tabs.append(...buttons);
  tray.append(tabs, panel);
  show(0);
}

/**
 * コース作り画面（DES-12, REQ-EDT-01, REQ-EDT-02, REQ-RAC-12）。左の列に ＜ もどる・番号・↶ もどす・● どうが（記録できる端末だけ）・▶ はしらせる、
 * 中央に canvas、右の列にトレイ。コースを読み込んだら、ストア・描画器・コントローラーをつなぐ。
 * 編集は自動保存に渡し、画面を離れる前に保存待ちを書き出す。
 */
export function createEditorScreen(ctx: AppContext, router: Router, courseId: string): Screen {
  let el: HTMLElement | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let controller: EditorController | null = null;
  let unsubscribe: (() => void) | null = null;
  let leaving = false;

  /** 保存待ちを書き出してから移る（もどる・はしらせる）。 */
  async function leave(route: Route): Promise<void> {
    if (leaving) return;
    leaving = true;
    await ctx.autosaver.flush();
    router.go(route);
  }

  async function load(parts: {
    canvas: HTMLCanvasElement;
    tray: HTMLElement;
    number: HTMLElement;
    undo: HTMLButtonElement;
  }): Promise<void> {
    let course: Course | null = null;
    try {
      course = await ctx.repo.get(courseId);
    } catch (e) {
      console.warn('course load failed', e);
    }
    if (el === null) return; // 読み込み中に画面を離れた
    if (course === null) {
      router.go({ name: 'list' });
      return;
    }
    const store = new EditorStore(course, { onSave: (c) => ctx.autosaver.schedule(c) });
    controller = new EditorController(parts.canvas, parts.tray, store, new Renderer(parts.canvas));
    parts.number.textContent = String(course.seq);
    const syncUndo = (): void => {
      parts.undo.disabled = !store.canUndo();
    };
    unsubscribe = store.subscribe(syncUndo);
    syncUndo();
    parts.undo.addEventListener('click', () => store.undo());
    setDebug('store', store);
    setDebug('editor', controller);
  }

  return {
    mount(root) {
      el = document.createElement('div');
      el.className = 'screen editor-screen';
      el.dataset.courseId = courseId;

      const left = document.createElement('div');
      left.className = 'editor-left';
      const back = columnButton('btn btn-icon', COPY.back, '＜', false);
      back.addEventListener('click', () => void leave({ name: 'list' }));
      const number = document.createElement('div');
      number.className = 'editor-number';
      number.dataset.testid = 'course-number';
      const undo = columnButton('btn editor-btn', COPY.undo, '↶', true);
      undo.disabled = true;
      const run = columnButton('btn editor-btn editor-run', COPY.run, '▶', true);
      run.addEventListener('click', () => {
        ctx.sound.unlock(); // iOS は、タップの中で（await より前に）呼ばないと音を出させてくれない（DES-16）
        void leave({ name: 'race', courseId });
      });
      left.append(back, number, undo);
      if (canRecord()) left.append(videoToggle());
      left.append(run);

      const stage = document.createElement('div');
      stage.className = 'editor-stage';
      canvas = document.createElement('canvas');
      canvas.className = 'editor-canvas';
      stage.append(canvas);

      const tray = document.createElement('div');
      tray.className = 'editor-tray';
      buildTray(tray, () => controller?.draggingTile ?? false);

      el.append(left, stage, tray);
      root.append(el);
      void load({ canvas, tray, number, undo });
    },
    unmount() {
      controller?.dispose();
      controller = null;
      unsubscribe?.();
      unsubscribe = null;
      el?.remove();
      el = null;
      // 外した canvas のバッファ（iOS は大きな canvas のメモリをすぐには返さない）を空にしてから手放す
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
      canvas = null;
    },
  };
}
