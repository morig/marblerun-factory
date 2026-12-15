import { describe, expect, it } from 'vitest';
import { COPY, COPY_EN, COPY_JA } from '../../src/app/copy';

/** REQ-ENV-01 の例外の語（依頼者の指定、改訂6）。増やすときは仕様書も直す。 */
const ALLOWED_WORDS = ['スマホ'];

describe('COPY', () => {
  it('[REQ-ENV-01] every UI string is hiragana only, apart from the allowed words', () => {
    for (const s of Object.values(COPY_JA)) {
      const rest = ALLOWED_WORDS.reduce((text, word) => text.replaceAll(word, ''), s);
      expect(rest).toMatch(/^[ぁ-ゟー　 ？！、。]+$/u);
    }
  });

  it('[REQ-ENV-01] has the exact strings the screens use', () => {
    expect(COPY.appName).toBe('まーぶるらん');
    expect(COPY.newCourse).toBe('あたらしく つくる');
    expect(COPY.deleteConfirm).toBe('けしても いい？');
    expect(COPY.delete).toBe('けす');
    expect(COPY.cancel).toBe('やめる');
    expect(COPY.back).toBe('もどる');
    expect(COPY.rotate).toBe('スマホを よこむきに してね');
  });

  it('[REQ-LNG-02] the English table has the same keys and only plain English', () => {
    expect(Object.keys(COPY_EN).sort()).toEqual(Object.keys(COPY_JA).sort());
    for (const s of Object.values(COPY_EN)) expect(s).toMatch(/^[\x20-\x7E]+$/);
  });

  it('[REQ-LNG-02] has the exact English strings', () => {
    expect(COPY_EN).toEqual({
      appName: 'Marble Run',
      newCourse: 'New',
      deleteConfirm: 'Delete it?',
      delete: 'Delete',
      cancel: 'Cancel',
      back: 'Back',
      undo: 'Undo',
      run: 'Go!',
      tabFixed: 'Still',
      tabFree: 'Moving',
      tabForce: 'Power',
      rect: 'Rectangle',
      circle: 'Circle',
      triangle: 'Triangle',
      nail: 'Nail',
      spring: 'Spring',
      cannon: 'Cannon',
      fan: 'Fan',
      end: 'Done',
      result: 'Results',
      again: 'Again',
      edit: 'Edit',
      rotate: 'Turn your phone sideways',
      video: 'Video',
      videoOn: 'Record',
      videoOff: "Don't record",
      saveVideo: 'Save video',
      preparingVideo: 'Making the video...',
    });
  });

  it('[REQ-RAC-12][REQ-RAC-14] has the video switch and the save button strings', () => {
    expect(COPY.video).toBe('どうが');
    expect(COPY.videoOn).toBe('とる');
    expect(COPY.videoOff).toBe('とらない');
    expect(COPY.saveVideo).toBe('どうがを ほぞん');
    expect(COPY.preparingVideo).toBe('どうがを じゅんびちゅう');
  });
});
