import { createCourse } from '../model/course';
import type { CourseListItem } from '../storage/repository';
import { COPY } from './copy';
import { GUIDE_COPY } from './guideCopy';
import type { AppContext, Router, Screen } from './router';
import { makeThumbnail } from './thumbnail';

/** コース一覧（DES-12）。正方形のサムネイルと番号の帯のカードを、画面の幅に入るだけの列（少なくとも 2）に並べる（改訂8）。カードを押すと開き、✕ は確認のあとで消す。 */
export function createListScreen(ctx: AppContext, router: Router): Screen {
  let el: HTMLElement | null = null;
  let grid: HTMLElement | null = null;
  let newButton: HTMLButtonElement | null = null;
  /** コースの id → そのカードのサムネイルの枠。サムネイルを後から入れるため。 */
  let thumbSlots = new Map<string, HTMLElement>();

  function button(className: string, label?: string): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = className;
    if (label !== undefined) b.textContent = label;
    return b;
  }

  /** 保存待ちを書き出してから一覧を読み直す（コース作りから戻った直後でも新しいサムネイルが出る）。 */
  async function refresh(): Promise<void> {
    let items: CourseListItem[] = [];
    try {
      await ctx.autosaver.flush();
      items = await ctx.repo.list();
    } catch (e) {
      console.warn('course list failed', e);
    }
    if (grid === null) return; // 読み込み中に画面を離れた
    thumbSlots = new Map();
    grid.replaceChildren(...items.map((item) => card(item)));
    await remakeMissingThumbnails(items);
  }

  /**
   * サムネイルのないコース（作れなかった・改訂8より前の横長や縦長しかない）は、ここで作って保存し、カードに入れる（DES-12, DES-17）。
   * サムネイルだけを書く（putThumbnail）ので、開いたばかりのコースを古い版で上書きしない。
   */
  async function remakeMissingThumbnails(items: CourseListItem[]): Promise<void> {
    for (const item of items) {
      if (item.thumbnail !== null) continue;
      try {
        const course = await ctx.repo.get(item.id);
        const thumbnail = course === null ? undefined : makeThumbnail(course);
        if (thumbnail === undefined) continue;
        await ctx.repo.putThumbnail(item.id, thumbnail);
        if (grid === null) return; // 画面を離れた
        thumbSlots.get(item.id)?.replaceChildren(thumbImage(thumbnail));
      } catch (e) {
        console.warn('thumbnail remake failed', e);
      }
    }
  }

  function thumbImage(src: string): HTMLImageElement {
    const img = document.createElement('img');
    img.src = src;
    img.alt = '';
    img.draggable = false;
    return img;
  }

  function card(item: CourseListItem): HTMLElement {
    const root = document.createElement('div');
    root.className = 'course-card';
    root.dataset.testid = 'course-card';

    const open = button('course-open');
    const thumb = document.createElement('span');
    thumb.className = 'course-thumb';
    if (item.thumbnail !== null) thumb.append(thumbImage(item.thumbnail));
    thumbSlots.set(item.id, thumb);
    const number = document.createElement('span');
    number.className = 'course-number';
    number.textContent = String(item.seq);
    open.append(thumb, number);
    open.addEventListener('click', () => router.go({ name: 'editor', courseId: item.id }));

    const del = button('course-delete', '✕');
    del.setAttribute('aria-label', COPY.delete);
    del.addEventListener('click', () => confirmDelete(item.id));

    root.append(open, del);
    return root;
  }

  function confirmDelete(id: string): void {
    if (el === null) return;
    const backdrop = document.createElement('div');
    backdrop.className = 'dialog-backdrop';
    const dialog = document.createElement('div');
    dialog.className = 'dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'delete-confirm-message');

    const message = document.createElement('p');
    message.id = 'delete-confirm-message';
    message.className = 'dialog-message';
    message.textContent = COPY.deleteConfirm;

    const actions = document.createElement('div');
    actions.className = 'dialog-actions';
    const cancel = button('btn', COPY.cancel);
    const ok = button('btn btn-danger', COPY.delete);
    actions.append(cancel, ok);
    dialog.append(message, actions);
    backdrop.append(dialog);
    el.append(backdrop);

    cancel.addEventListener('click', () => backdrop.remove());
    ok.addEventListener('click', () => {
      cancel.disabled = true;
      ok.disabled = true;
      void remove(id).finally(() => backdrop.remove());
    });
    cancel.focus(); // うっかり押しても消えないほうに置く
  }

  async function remove(id: string): Promise<void> {
    try {
      await ctx.autosaver.flush(); // 保存待ちが残っていると、消したコースが書き戻されてしまう
      await ctx.repo.remove(id);
    } catch (e) {
      console.warn('course delete failed', e);
    }
    await refresh();
  }

  async function createAndOpen(): Promise<void> {
    if (newButton) newButton.disabled = true;
    try {
      const course = createCourse(await ctx.repo.nextSeq());
      await ctx.repo.put(course, makeThumbnail(course));
      router.go({ name: 'editor', courseId: course.id });
    } catch (e) {
      console.warn('course create failed', e);
      if (newButton) newButton.disabled = false;
    }
  }

  return {
    mount(root) {
      el = document.createElement('div');
      el.className = 'screen list-screen';

      const header = document.createElement('header');
      header.className = 'list-header';
      const title = document.createElement('h1');
      title.className = 'list-title';
      title.textContent = COPY.appName;
      newButton = button('btn btn-primary', COPY.newCourse);
      newButton.addEventListener('click', () => void createAndOpen());
      header.append(title, newButton);
      const installGuide = ctx.installGuide;
      if (installGuide !== undefined) {
        // おうちの方向けなので GUIDE_COPY（REQ-APP-04）。ブラウザで開いたときだけ出る
        const install = button('btn list-install', GUIDE_COPY.openButton);
        install.dataset.testid = 'open-install-guide';
        install.addEventListener('click', () => installGuide());
        newButton.before(install); // 「あたらしく つくる」は右端のまま
      }

      grid = document.createElement('div');
      grid.className = 'course-grid';

      el.append(header, grid);
      root.append(el);
      void refresh();
    },
    unmount() {
      el?.remove();
      el = null;
      grid = null;
      newButton = null;
    },
  };
}
