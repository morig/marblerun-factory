// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { COPY } from '../../src/app/copy';
import { showResult } from '../../src/app/resultOverlay';
import type { RaceResultEntry } from '../../src/sim/raceSim';

const entries: RaceResultEntry[] = [
  { marble: 3, color: '#43a047', status: 'finished', rank: 1 },
  { marble: 0, color: '#e53935', status: 'finished', rank: 2 },
  { marble: 5, color: '#fb8c00', status: 'unranked', rank: null },
  { marble: 1, color: '#1e88e5', status: 'out', rank: null },
];

function setup(list: RaceResultEntry[] = entries) {
  const root = document.createElement('div');
  document.body.append(root);
  const handlers = { again: vi.fn(), edit: vi.fn() };
  const close = showResult(root, list, handlers);
  return { root, handlers, close };
}

const buttonNamed = (root: HTMLElement, name: string): HTMLButtonElement =>
  [...root.querySelectorAll('button')].find((b) => b.textContent === name)!;

afterEach(() => {
  document.body.replaceChildren();
});

describe('showResult', () => {
  it('[REQ-RAC-08] shows けっか with one row per entry, in the order given, each with its status and colour', () => {
    const { root } = setup();
    expect(root.querySelector('h2')?.textContent).toBe(COPY.result);
    const rows = [...root.querySelectorAll<HTMLElement>('[data-testid=result-row]')];
    expect(rows.map((r) => r.dataset.status)).toEqual(['finished', 'finished', 'unranked', 'out']);
    expect(rows.map((r) => r.dataset.color)).toEqual(entries.map((e) => e.color));
  });

  it('[REQ-RAC-08] finished rows show their rank; unranked and out rows show no numeral', () => {
    const { root } = setup();
    const rows = [...root.querySelectorAll<HTMLElement>('[data-testid=result-row]')];
    expect(rows.map((r) => r.textContent)).toEqual(['1', '2', '', '']);
  });

  it('[REQ-RAC-08] もういっかい and なおす call their handlers, and only once', () => {
    const { root, handlers } = setup();
    const again = buttonNamed(root, COPY.again);
    again.click();
    again.click();
    buttonNamed(root, COPY.edit).click();
    expect(handlers.again).toHaveBeenCalledTimes(1);
    expect(handlers.edit).not.toHaveBeenCalled();
  });

  it('the returned function removes the overlay', () => {
    const { root, close } = setup();
    expect(root.querySelector('.result-backdrop')).not.toBeNull();
    close();
    expect(root.querySelector('.result-backdrop')).toBeNull();
    expect(root.children).toHaveLength(0);
  });

  it('an empty result still shows the title and both buttons', () => {
    const { root } = setup([]);
    expect(root.querySelectorAll('[data-testid=result-row]')).toHaveLength(0);
    expect(buttonNamed(root, COPY.again)).toBeDefined();
    expect(buttonNamed(root, COPY.edit)).toBeDefined();
  });
});
