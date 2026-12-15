/**
 * 日本語の画面の文字（REQ-ENV-01）。ひらがな・長音「ー」・空白・句読点だけ。例外は rotate の「スマホ」（依頼者の指定、改訂6）。
 * ほかのファイルに文字を直書きしない。画面は `COPY`（今の言語の値）から、使うたびに（関数の中で）読む。
 */
export const COPY_JA = {
  appName: 'まーぶるらん',
  newCourse: 'あたらしく つくる',
  deleteConfirm: 'けしても いい？',
  delete: 'けす',
  cancel: 'やめる',
  back: 'もどる',
  undo: 'もどす',
  run: 'はしらせる',
  tabFixed: 'うごかない',
  tabFree: 'うごく',
  tabForce: 'ちから',
  rect: 'しかく',
  circle: 'まる',
  triangle: 'さんかく',
  nail: 'くぎ',
  spring: 'ばね',
  cannon: 'たいほう',
  fan: 'せんぷうき',
  end: 'おわり',
  result: 'けっか',
  again: 'もういっかい',
  edit: 'なおす',
  rotate: 'スマホを よこむきに してね',
  video: 'どうが',
  videoOn: 'とる',
  videoOff: 'とらない',
  saveVideo: 'どうがを ほぞん',
  preparingVideo: 'どうがを じゅんびちゅう',
} as const;

export type CopyKey = keyof typeof COPY_JA;

/** 英語の画面の文字（REQ-LNG-02）。子どもにも分かる短い単語だけ。キーが足りないと tsc が落ちる。 */
export const COPY_EN: Record<CopyKey, string> = {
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
};

/**
 * 今の言語の文字。起動のとき `setLanguage`（lang.ts）が中身を入れ替える。読み込んだ直後は日本語。
 * モジュールの最上位で読むと、日本語のまま固まる。
 */
export const COPY: Record<CopyKey, string> = { ...COPY_JA };

