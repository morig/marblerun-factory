// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { BackGuard, type GuardWindow } from '../../src/app/backGuard';

/**
 * A window with a small session history like a browser's: entries and a current index. pushState drops the entries
 * ahead and adds one; back() moves down and sends popstate; navigate() is a fragment navigation (a new entry, then
 * popstate with a null state, as browsers do when location.hash is set).
 */
function fakeWindow(initial: Array<{ state: unknown; url: string }> = [{ state: null, url: '#/' }]) {
  const target = new EventTarget();
  const entries = [...initial];
  let index = entries.length - 1;
  const calls: Array<{ op: 'push' | 'replace'; state: unknown; url: string | undefined }> = [];
  const push = (state: unknown, url: string) => {
    entries.splice(index + 1);
    entries.push({ state, url });
    index = entries.length - 1;
  };
  const history = {
    get state() {
      return entries[index]!.state;
    },
    get length() {
      return entries.length;
    },
    pushState(state: unknown, _unused: string, url?: string | URL | null) {
      calls.push({ op: 'push', state, url: url?.toString() });
      push(state, url?.toString() ?? entries[index]!.url);
    },
    replaceState(state: unknown, _unused: string, url?: string | URL | null) {
      calls.push({ op: 'replace', state, url: url?.toString() });
      entries[index] = { state, url: url?.toString() ?? entries[index]!.url };
    },
  };
  const win: GuardWindow = {
    history,
    addEventListener: (type, listener, options) => target.addEventListener(type, listener, options),
    removeEventListener: (type, listener, options) => target.removeEventListener(type, listener, options),
  };
  const popstate = () => target.dispatchEvent(new PopStateEvent('popstate', { state: entries[index]!.state }));
  return {
    win,
    calls,
    url: () => entries[index]!.url,
    touch: () => target.dispatchEvent(new Event('pointerup')),
    back: () => {
      index -= 1;
      popstate();
    },
    forward: () => {
      index += 1;
      popstate();
    },
    navigate: (url: string) => {
      push(null, url);
      popstate();
    },
  };
}

const GUARD = { marblerunGuard: true };

describe('BackGuard (DES-22)', () => {
  it('[REQ-APP-06] a touch adds one guard entry, and only one', () => {
    const { win, calls, touch } = fakeWindow();
    new BackGuard(win, () => '#/edit/a').start();
    expect(calls).toEqual([]); // never without a touch: Chrome would skip such an entry on back
    touch();
    expect(calls).toEqual([{ op: 'push', state: GUARD, url: '#/edit/a' }]);
    touch();
    expect(calls).toHaveLength(1);
  });

  it('[REQ-APP-06] going back keeps the screen and puts the URL back', () => {
    const { win, calls, touch, back, url } = fakeWindow();
    let hash = '#/edit/a';
    new BackGuard(win, () => hash).start();
    touch();
    hash = '#/race/a';
    back(); // off the guard entry, onto the first one ('#/')
    expect(calls.at(-1)).toEqual({ op: 'replace', state: null, url: '#/race/a' });
    expect(url()).toBe('#/race/a');
    touch(); // the next touch puts the guard back
    expect(calls.at(-1)).toEqual({ op: 'push', state: GUARD, url: '#/race/a' });
    expect(calls).toHaveLength(3);
  });

  it('[REQ-APP-06] going forward onto the guard does nothing', () => {
    const { win, calls, touch, back, forward } = fakeWindow();
    new BackGuard(win, () => '#/').start();
    touch();
    back();
    forward();
    expect(calls.map((c) => c.op)).toEqual(['push', 'replace']);
    touch(); // the guard entry is there again: nothing to add
    expect(calls).toHaveLength(2);
  });

  it('[REQ-APP-06] a new URL set by a script or typed in is not taken for a back', () => {
    const { win, calls, touch, navigate, back, url } = fakeWindow();
    let hash = '#/edit/a';
    new BackGuard(win, () => hash).start();
    touch();
    navigate('#/race/a'); // location.hash = '#/race/a': the router's hashchange shows the race
    expect(calls).toHaveLength(1); // nothing put back
    expect(url()).toBe('#/race/a');
    hash = '#/race/a';
    touch(); // guard the new screen
    expect(calls.at(-1)).toEqual({ op: 'push', state: GUARD, url: '#/race/a' });
    back(); // and a back from there is caught again
    expect(calls.at(-1)).toEqual({ op: 'replace', state: null, url: '#/race/a' });
  });

  it('[REQ-APP-06] stop removes the listeners', () => {
    const { win, calls, touch, back } = fakeWindow();
    const guard = new BackGuard(win, () => '#/');
    guard.start();
    touch();
    guard.stop();
    touch();
    back();
    expect(calls).toHaveLength(1);
  });

  it('[REQ-APP-06] opened again on a guard entry (a reload), it starts over so the next back is still caught', () => {
    // After a reload (the app's own update, or a tab the phone brought back), the entry below belongs to the old page:
    // going back to it would load the page again. So the guard is laid anew, by this page.
    const { win, calls, touch, back, url } = fakeWindow([
      { state: null, url: '#/' },
      { state: GUARD, url: '#/edit/a' },
    ]);
    new BackGuard(win, () => '#/edit/a').start();
    expect(calls).toEqual([{ op: 'replace', state: null, url: '#/edit/a' }]);
    touch();
    expect(calls.at(-1)).toEqual({ op: 'push', state: GUARD, url: '#/edit/a' });
    back(); // lands on the entry this page made plain, not on the old page's one
    expect(calls.at(-1)).toEqual({ op: 'replace', state: null, url: '#/edit/a' });
    expect(url()).toBe('#/edit/a');
  });
});

