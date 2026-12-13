import { describe, expect, it } from 'vitest';
import { COPY } from '../../src/app/copy';

describe('COPY', () => {
  it('[REQ-ENV-01] every UI string is hiragana only', () => {
    for (const s of Object.values(COPY)) expect(s).toMatch(/^[ぁ-ゟー　 ？！、。]+$/u);
  });

  it('[REQ-ENV-01] has the exact strings the screens use', () => {
    expect(COPY.appName).toBe('まーぶるらん');
    expect(COPY.newCourse).toBe('あたらしく つくる');
    expect(COPY.deleteConfirm).toBe('けしても いい？');
    expect(COPY.delete).toBe('けす');
    expect(COPY.cancel).toBe('やめる');
    expect(COPY.back).toBe('もどる');
    expect(COPY.rotate).toBe('よこに してね');
  });

  it('[REQ-RAC-12][REQ-RAC-14] has the video switch and the save button strings', () => {
    expect(COPY.video).toBe('どうが');
    expect(COPY.videoOn).toBe('とる');
    expect(COPY.videoOff).toBe('とらない');
    expect(COPY.saveVideo).toBe('どうがを ほぞん');
    expect(COPY.preparingVideo).toBe('どうがを じゅんびちゅう');
  });
});
