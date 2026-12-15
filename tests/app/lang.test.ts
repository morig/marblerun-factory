// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { COPY, COPY_EN, COPY_JA } from '../../src/app/copy';
import { GUIDE_COPY, GUIDE_COPY_EN, GUIDE_COPY_JA } from '../../src/app/guideCopy';
import { currentLang, detectLang, setLanguage } from '../../src/app/lang';

afterEach(() => {
  setLanguage('ja');
  document.head.replaceChildren();
  document.title = '';
  document.documentElement.removeAttribute('lang');
});

describe('detectLang (DES-23)', () => {
  it.each([[['ja-JP']], [['ja']], [['JA-jp', 'en']]])(
    '[REQ-LNG-01] a Japanese device stays Japanese: %j',
    (languages) => {
      expect(detectLang(languages)).toBe('ja');
    },
  );

  it.each([[['en-US', 'ja']], [['fr-FR']], [['zh-CN']]])(
    '[REQ-LNG-01] the first language decides, and every language but Japanese gets English: %j',
    (languages) => {
      expect(detectLang(languages)).toBe('en');
    },
  );

  it('[REQ-LNG-01] with no language information it stays Japanese', () => {
    expect(detectLang([])).toBe('ja');
  });

  it('[REQ-LNG-01] ?lang=en and ?lang=ja decide for themselves, and other values are ignored', () => {
    expect(detectLang(['ja'], '?lang=en')).toBe('en');
    expect(detectLang(['en-US'], '?lang=ja')).toBe('ja');
    expect(detectLang(['en-US'], '?lang=xx')).toBe('en');
    expect(detectLang(['ja'], '?other=1')).toBe('ja');
  });
});

describe('setLanguage (DES-23)', () => {
  it('[REQ-LNG-01] before a language is chosen, the texts are Japanese', () => {
    expect(currentLang()).toBe('ja');
    expect(COPY).toEqual(COPY_JA);
    expect(GUIDE_COPY).toEqual(GUIDE_COPY_JA);
  });

  it('[REQ-LNG-02][REQ-LNG-03] swaps COPY and GUIDE_COPY, and back', () => {
    setLanguage('en');
    expect(currentLang()).toBe('en');
    expect(COPY.newCourse).toBe('New');
    expect(COPY).toEqual(COPY_EN);
    expect(GUIDE_COPY).toEqual(GUIDE_COPY_EN);
    expect(GUIDE_COPY.iosSteps).toHaveLength(4);
    setLanguage('ja');
    expect(COPY).toEqual(COPY_JA);
    expect(GUIDE_COPY).toEqual(GUIDE_COPY_JA);
  });

  it('[REQ-LNG-04] sets <html lang>, the page title and the iPhone home screen name', () => {
    document.head.innerHTML = '<meta name="apple-mobile-web-app-title" content="まーぶるらん">';
    const appleTitle = () => document.querySelector('meta[name="apple-mobile-web-app-title"]')!.getAttribute('content');
    setLanguage('en');
    expect(document.documentElement.lang).toBe('en');
    expect(document.title).toBe('Marble Run');
    expect(appleTitle()).toBe('Marble Run');
    setLanguage('ja');
    expect(document.documentElement.lang).toBe('ja');
    expect(document.title).toBe('まーぶるらん');
    expect(appleTitle()).toBe('まーぶるらん');
  });

  it('[REQ-LNG-04] points the manifest link at the English manifest, and back', () => {
    document.head.innerHTML = '<link rel="manifest" href="/marblerun-factory/manifest.webmanifest">';
    const href = () => document.querySelector('link[rel="manifest"]')!.getAttribute('href');
    setLanguage('en');
    expect(href()).toBe('/marblerun-factory/manifest.en.webmanifest');
    setLanguage('en');
    expect(href()).toBe('/marblerun-factory/manifest.en.webmanifest');
    setLanguage('ja');
    expect(href()).toBe('/marblerun-factory/manifest.webmanifest');
  });
});
