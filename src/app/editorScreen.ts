import { COPY } from './copy';
import type { AppContext, Router, Screen } from './router';

/**
 * コース作り画面の仮。左の列の一番上に ＜（もどる）があるだけ。Task 15 で置き換える。
 */
export function createEditorScreen(_ctx: AppContext, router: Router, courseId: string): Screen {
  let el: HTMLElement | null = null;
  return {
    mount(root) {
      el = document.createElement('div');
      el.className = 'screen editor-screen';
      el.dataset.courseId = courseId;

      const left = document.createElement('div');
      left.className = 'editor-left';
      const back = document.createElement('button');
      back.type = 'button';
      back.className = 'btn btn-icon';
      back.setAttribute('aria-label', COPY.back);
      back.textContent = '＜';
      back.addEventListener('click', () => router.go({ name: 'list' }));
      left.append(back);

      el.append(left);
      root.append(el);
    },
    unmount() {
      el?.remove();
      el = null;
    },
  };
}
