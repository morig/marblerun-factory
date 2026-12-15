/**
 * ホーム画面に追加の案内の文字（REQ-APP-04, DES-22）。おうちの方向けなので、ふつうの日本語（漢字を含む）で書く。
 * 端末のメニューの名前（「ホーム画面に追加」など）と同じ言葉を使うため。REQ-ENV-01（ひらがなだけ）の例外で、
 * 案内と一覧の「ホーム画面に追加」ボタン（どちらもブラウザで開いたときだけ出る）にしか使わない。子ども向けの文字は COPY に置く。
 * 英語の案内（REQ-LNG-03）は GUIDE_COPY_EN。ボタンやメニューの名前は、英語の iPhone・Android の画面の言葉に合わせる。
 */
export interface GuideCopy {
  openButton: string;
  forParents: string;
  title: string;
  installButton: string;
  installed: string;
  androidMenu: string;
  iosTitle: string;
  iosSteps: readonly string[];
  iosNote: string;
  otherMenu: string;
  playHere: string;
  iosPlayHere: string;
}

export const GUIDE_COPY_JA: GuideCopy = {
  openButton: 'ホーム画面に追加',
  forParents: 'おうちの方へ',
  title: 'ホーム画面に追加すると、全画面で遊べます',
  installButton: 'ホーム画面に追加',
  installed: '追加しました。ホーム画面の「まーぶるらん」から開いてください',
  androidMenu: 'Chrome の右上の ︙ から「ホーム画面に追加」または「アプリをインストール」を押してください',
  iosTitle: '遊ぶ前に、ホーム画面に追加してください',
  iosSteps: [
    '共有ボタンを押します（画面の上か下にあります。見当たらなければ「…」を押します）',
    '「ホーム画面に追加」を押します',
    '右上の「追加」を押します',
    'ホーム画面の「まーぶるらん」を開いて遊びます',
  ],
  // iPhone は Safari とホーム画面版で保存場所が別。伝わりにくいので理由は書かず、起きることだけを書く（依頼者と決めた文）
  iosNote: 'ためしに作ったコースは、引き継がれません。',
  otherMenu: 'ブラウザのメニューから「ホーム画面に追加」を押してください',
  playHere: 'このまま あそぶ',
  iosPlayHere: 'ためしに あそぶ',
};

export const GUIDE_COPY_EN: GuideCopy = {
  openButton: 'Add to Home Screen',
  forParents: 'For parents',
  title: 'Add to your home screen to play full screen',
  installButton: 'Add to Home Screen',
  installed: 'Added! Open "Marble Run" from your home screen',
  androidMenu: 'In Chrome, tap ⋮ at the top right, then "Add to Home screen" or "Install app"',
  iosTitle: 'Add this to your Home Screen before you play',
  iosSteps: [
    'Tap the Share button (at the top or bottom of the screen; if you can\'t see it, tap "...")',
    'Tap "Add to Home Screen"',
    'Tap "Add" at the top right',
    'Open "Marble Run" from your Home Screen and play',
  ],
  iosNote: 'Courses made while trying it out will not carry over.',
  otherMenu: 'Open your browser menu and tap "Add to Home Screen"',
  playHere: 'Play in the browser',
  iosPlayHere: 'Try it out',
};

/** 今の言語の案内の文字。`setLanguage`（lang.ts）が中身を入れ替える。読み込んだ直後は日本語。使うたびに（関数の中で）読む。 */
export const GUIDE_COPY: GuideCopy = { ...GUIDE_COPY_JA };
