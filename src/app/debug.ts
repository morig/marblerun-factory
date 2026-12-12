declare global {
  interface Window {
    __mr?: Record<string, unknown>;
  }
}

/** E2E 用の入口。mode が e2e のビルドでだけ `window.__mr[key]` に値を置く（製品ビルドには何も出さない）。 */
export function setDebug(key: string, value: unknown): void {
  if (import.meta.env.MODE !== 'e2e') return;
  (window.__mr ??= {})[key] = value;
}
