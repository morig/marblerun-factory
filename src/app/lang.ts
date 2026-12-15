import { COPY, COPY_EN, COPY_JA } from './copy';
import { GUIDE_COPY, GUIDE_COPY_EN, GUIDE_COPY_JA } from './guideCopy';

/**
 * 画面の言語（REQ-LNG-01〜04, DES-23）。起動のとき 1 回だけ決める。国や場所では決めず、端末の言語設定で決める。
 */
export type Lang = 'ja' | 'en';

/**
 * `?lang=en`・`?lang=ja`（確認用）があればそれ。なければ言語設定の先頭が日本語なら日本語、それ以外は英語。
 * 言語の情報がなければ日本語。
 */
export function detectLang(languages: readonly string[], search = ''): Lang {
  const asked = new URLSearchParams(search).get('lang');
  if (asked === 'en' || asked === 'ja') return asked;
  const first = languages[0]?.toLowerCase();
  if (first === undefined) return 'ja';
  return first.startsWith('ja') ? 'ja' : 'en';
}

let current: Lang = 'ja';

export function currentLang(): Lang {
  return current;
}

/**
 * 文字の表を入れ替え、ページの `lang`・タイトル・iPhone のホーム画面の名前を言語に合わせる。何度呼んでもよい。
 * `COPY`・`GUIDE_COPY` は 1 つのオブジェクトのまま中身だけ替えるので、画面は使うたびに読めばよい。
 */
export function setLanguage(lang: Lang, doc: Document = document): void {
  current = lang;
  Object.assign(COPY, lang === 'en' ? COPY_EN : COPY_JA);
  Object.assign(GUIDE_COPY, lang === 'en' ? GUIDE_COPY_EN : GUIDE_COPY_JA);
  doc.documentElement.lang = lang;
  doc.title = COPY.appName;
  doc.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', COPY.appName);
  // 追加のときの名前は、そのときのマニフェストから取られる（英語のマニフェストは vite.config.ts が出す）
  const link = doc.querySelector('link[rel="manifest"]');
  const href = link?.getAttribute('href');
  if (link && href) link.setAttribute('href', href.replace(/manifest(\.en)?\.webmanifest/, lang === 'en' ? 'manifest.en.webmanifest' : 'manifest.webmanifest'));
}
