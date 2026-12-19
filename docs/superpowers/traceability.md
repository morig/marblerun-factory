# トレーサビリティ対応表

このファイルは `npm run trace` が生成する。手で編集しない。

要件: 74、抜け: 0

| ID | 要件 | 設計 | タスク | 自動テスト | 手動確認 |
| --- | --- | --- | --- | --- | --- |
| REQ-GEN-01 | 子どもがやることは2つだけ。1. コースを作る 2. レースを見る（レース中に部品を操作することはない） | DES-01, DES-12, DES-14 | 16 | `e2e/race.spec.ts` | - |
| REQ-ENV-01 | 利用者: 6歳の子ども。文字はひらがなとアイコンだけを使う（提案・異論なし）。例外は 2 つ。ブラウザで開いたときだけ出る、おうちの方向けの案内（REQ-APP-04、改訂4）と、向きの案内「スマホを たてむきに してね」の「スマホ」（カタカナ。依頼者の指定、改訂6。言葉は改訂7で変えた）。英語のときは、短くやさしい英単語（REQ-LNG-02、改訂6） | DES-12, DES-23 | 13, 27, 28 | `tests/app/copy.test.ts` | - |
| REQ-ENV-02 | 端末: スマートフォン、縦向きで使う（改訂7: 改訂1の横向きから戻した）。iPhone は向きを固定できないので、横向きにしたときは全面に「スマホを たてむきに してね」を出し、レースと動画記録もいっしょに止める | DES-02, DES-12, DES-18 | 13, 20, 27, 30, 32 | `tests/app/raceScreen.dom.test.ts`, `e2e/list.spec.ts`, `e2e/race.spec.ts` | MC-10, MC-22, MC-24 |
| REQ-ENV-03 | iPhone と Android の両方 | DES-18 | 18, 20 | `e2e/pwa.spec.ts` | MC-01, MC-02 |
| REQ-ENV-04 | 実際に使う端末: iPhone 14 Pro。これを基準に動作を確認する。Android は同世代の新しめの機種で動けばよい（設計者の判断）。古い機種向けの性能対策は後回しでよい | DES-08, DES-14, DES-15 | 7, 10, 16, 20 | `tests/perf/ghosts.perf.test.ts`, `tests/race/loop.test.ts`, `tests/render/view.test.ts`, `e2e/race.spec.ts` | MC-01 |
| AG-01 | 操作が細かすぎる、または手順が多すぎて、6歳が自力でコースを作れない | DES-04, DES-11 | 3, 14, 20 | `tests/editor/controller.dom.test.ts`, `tests/editor/gestures.test.ts`, `tests/model/geometry.test.ts`, `tests/render/view.test.ts`, `e2e/editor.spec.ts` | MC-03 |
| AG-02 | 編集中に見えていた配置と、レース開始時の状態が予告なく食い違う（置いたドミノが勝手に倒れる等） | DES-08 | 7, 15 | `tests/sim/ghosts.test.ts`, `e2e/editor.spec.ts` | - |
| AG-03 | 速いマーブルが薄い部品をすり抜けるなど、物理の破綻が目に見える | DES-05 | 4 | `tests/physics/world.test.ts` | - |
| AG-04 | レースが終わらない、または画面外で何が起きているか子どもにわからない | DES-07, DES-13 | 6, 11, 20 | `tests/race/camera.test.ts`, `tests/sim/raceSim.rules.test.ts`, `tests/sim/raceSim.test.ts` | MC-12 |
| REQ-TEC-01 | 開発機が Windows。iPhone 向けネイティブアプリのビルドには原則 Mac が必要なので、まずは Web アプリとして作る | DES-01 | 1, 20 | - | MC-08 |
| REQ-TEC-02 | オフラインで動く。データは端末内に保存する | DES-17, DES-18 | 12, 18 | `tests/storage/autosave.test.ts`, `tests/storage/repository.test.ts`, `e2e/pwa.spec.ts` | MC-06 |
| REQ-TEC-03 | 将来、ストア向けアプリ化（例: Capacitor で包む）やログイン・課金を後付けできる構造にする | DES-17 | 12, 20 | `tests/storage/autosave.test.ts`, `tests/storage/repository.test.ts` | MC-07 |
| REQ-PHY-01 | 部品に役割はない。すべてただの物体として物理演算し、その結果でマーブルの進む方向が決まる | DES-05 | 4, 20 | `tests/physics/world.test.ts` | MC-11 |
| REQ-PHY-02 | 例外は「力を出す部品」（ばね、大砲、扇風機）だけ | DES-06 | 5 | `tests/physics/forces.test.ts` | - |
| REQ-PHY-03 | マーブル同士は衝突しない（すり抜ける）。マーブルと部品は衝突する | DES-05 | 4 | `tests/physics/world.test.ts` | - |
| REQ-PHY-04 | 動く部品の世界は全マーブルで共通。先頭のマーブルが倒したドミノは、後続のマーブルにとって倒れたまま。マーブル同士の干渉はこの間接的なものだけ | DES-05 | 4 | `tests/physics/world.test.ts` | - |
| REQ-PHY-05 | 同じ条件なら毎回同じ結果になってよい（決定論的でよい）。ただしスタート位置に微小なランダムを入れ、レースごとに展開が変わるようにする | DES-07 | 6, 16 | `tests/sim/raceSim.test.ts`, `e2e/race.spec.ts` | - |
| REQ-PRT-01 | 部品は置くときに次のどれかを選ぶ。置いた後に固定と自由を切り替えることはできない（変えたいときは消して置き直す）。 | DES-03, DES-10 | 2, 9, 15 | `tests/editor/store.test.ts`, `tests/model/course.test.ts`, `e2e/editor.spec.ts` | - |
| REQ-PRT-02 | 固定部品（うごかない）: 長方形、円、三角形。灰色の石のような見た目。重力でも衝突でも動かない | DES-03, DES-04, DES-05, DES-15 | 3, 4, 10 | `tests/model/geometry.test.ts`, `tests/physics/colliders.test.ts`, `tests/physics/world.test.ts` | - |
| REQ-PRT-03 | 自由部品（うごく）: 長方形、円、三角形。木目の見た目。重力と衝突で動く | DES-03, DES-04, DES-05, DES-15 | 3, 4, 10 | `tests/model/geometry.test.ts`, `tests/physics/colliders.test.ts`, `tests/physics/world.test.ts` | - |
| REQ-PRT-04 | くぎ: 自由部品に打つ。打った点で背景に留まり、その点を軸に回転する（シーソー、風車など） | DES-05, DES-09 | 4, 8 | `tests/editor/placement.test.ts`, `tests/editor/store.test.ts`, `tests/physics/forces.test.ts`, `tests/physics/world.test.ts`, `e2e/editor.spec.ts` | - |
| REQ-PRT-05 | 力を出す部品（固定のみ）: | DES-06 | 5 | `tests/physics/forces.test.ts` | - |
| REQ-PRT-06 | ばね: 触れた物体を強く跳ね返す | DES-06 | 5 | `tests/physics/forces.test.ts` | - |
| REQ-PRT-07 | 大砲: 筒のどこかに触れた物体を中に取り込み、0.5 秒ためてから砲口の向きへ発射する。ためている間、物体は見えず、大砲が震える。向きは回転で変える（改訂2） | DES-06 | 5, 21 | `tests/app/raceScreen.dom.test.ts`, `tests/physics/forces.test.ts`, `tests/race/loop.test.ts`, `tests/render/cannon.test.ts`, `tests/sim/raceSim.test.ts` | MC-17 |
| REQ-PRT-08 | 扇風機: 前方の一定範囲に常に風を出し、範囲内の物体を押す | DES-06 | 5 | `tests/physics/forces.test.ts` | - |
| REQ-PRT-09 | スタート: 新しいコースの上部中央に最初から1つ置いてある。動かせるが消せない。マーブルはここに並んで出発する | DES-03, DES-07, DES-10 | 2, 6, 8b, 9 | `tests/editor/store.test.ts`, `tests/model/course.test.ts`, `tests/sim/raceSim.test.ts` | - |
| REQ-PRT-10 | ゴール: 新しいコースではスタートの画面2枚分下に最初から1つ置いてある（改訂1・設計者の判断: 広いコースの底に置くと、最初のレースが長い落下になるため）。動かせるが消せない。マーブルが触れた順に順位が決まる | DES-03, DES-07, DES-10 | 2, 4, 6, 8b, 9 | `tests/editor/store.test.ts`, `tests/model/course.test.ts`, `tests/physics/world.test.ts`, `tests/sim/raceSim.rules.test.ts`, `tests/sim/raceSim.test.ts` | - |
| REQ-PRT-11 | すべての部品は、移動、大きさ変更（縦と横を別々に）、回転ができる | DES-03, DES-04 | 2, 3, 15 | `tests/editor/controller.test.ts`, `tests/model/course.test.ts`, `tests/model/geometry.test.ts`, `tests/physics/colliders.test.ts`, `e2e/editor.spec.ts` | - |
| REQ-PRT-12 | 全部品の素材は同じ（摩擦、弾み具合は一律） | DES-02, DES-05 | 4 | `tests/physics/world.test.ts` | - |
| REQ-PRT-13 | くぎのない自由部品は重力で落ちる。一番下の部品より下まで落ちたら消える（改訂1: 広いコースでは「コースの下端」を一番下の部品の下端とする）。床の上で倒れたドミノはそのまま残る。倒れた部品が道を塞ぐ問題はコースの作り方で避ける（子どもの工夫に任せる。将来見直す可能性あり） | DES-03, DES-05 | 4, 8b | `tests/model/course.test.ts`, `tests/physics/world.test.ts` | - |
| REQ-PRT-14 | 重さのバランスは「マーブルが当たれば、自由部品のドミノが倒れる」ことを満たすこと | DES-02, DES-05 | 4 | `tests/physics/world.test.ts` | - |
| REQ-CRS-01 | コースは横にも縦にも広い2Dの世界で、上下左右にスクロールして作る（改訂1。改訂7で「横向き。」を取った） | DES-02, DES-11, DES-15 | 10, 15, 30, 32 | `tests/render/view.test.ts`, `e2e/editor.spec.ts` | MC-14 |
| REQ-CRS-02 | 広さは、6歳の子どもには果てがないと感じられるほど広くする（依頼者の要望。大人が感じる無限ほどでなくてよい）。横 10 画面 × 縦 20 画面分の固定の広さとし、見て回れる範囲は置いた部品のまわり画面1枚分までにする（作るほど広がって見え、何もない所で迷子にならない）。「のばす」はなくす（改訂1。広さと見て回れる範囲は設計者の判断） | DES-02, DES-03, DES-15 | 2, 8b, 10, 15, 32 | `tests/model/course.test.ts`, `tests/render/view.test.ts`, `e2e/editor.spec.ts` | MC-14 |
| REQ-CRS-03 | コースの左右の端は見えない壁で、マーブルも部品も外へは出ない（設計者の判断）。端まで来ると背景の模様が終わって見える（改訂1） | DES-05, DES-09, DES-15 | 4, 8, 10 | `tests/editor/placement.test.ts`, `tests/physics/world.test.ts`, `tests/render/view.test.ts` | - |
| REQ-CRS-04 | 端末内に自動保存する。複数のコースを持てる。コース一覧はサムネイル付き（提案・異論なし） | DES-10, DES-17 | 9, 12, 13, 15, 33, 34 | `tests/app/listScreen.test.ts`, `tests/app/router.test.ts`, `tests/editor/store.test.ts`, `tests/storage/autosave.test.ts`, `tests/storage/repository.test.ts`, `e2e/editor.spec.ts`, `e2e/list.spec.ts` | MC-25 |
| REQ-EDT-01 | 上の行（改訂7: 改訂1の左の列から戻した）: もどる、コース名、「▶ はしらせる」 | DES-12 | 15, 30, 32 | `tests/app/editorScreen.dom.test.ts`, `e2e/editor.spec.ts` | MC-24 |
| REQ-EDT-02 | 下に部品トレイを常に表示する（改訂7: 改訂1の右の列から戻した）。タブは「うごかない」「うごく」「ちから」。部品を指でトレイからコースへ引っぱり出して置く | DES-11, DES-12 | 15, 30, 32 | `tests/editor/controller.dom.test.ts`, `e2e/editor.spec.ts` | MC-24 |
| REQ-EDT-03 | 操作: | DES-11, DES-15 | 10, 14, 15, 31, 32 | `tests/editor/controller.dom.test.ts`, `tests/editor/gestures.test.ts`, `tests/render/selection.dom.test.ts`, `tests/render/view.test.ts`, `e2e/editor.spec.ts` | MC-24 |
| REQ-EDT-04 | 「↶ もどす」ボタン（提案・異論なし） | DES-10 | 9, 15 | `tests/editor/store.test.ts`, `e2e/editor.spec.ts` | - |
| REQ-EDT-05 | 編集中は物理を止める。部品は置いた位置と角度のまま静止する | DES-10 | 9, 15 | `tests/editor/store.test.ts`, `e2e/editor.spec.ts` | - |
| REQ-EDT-06 | 吸着: 自由部品を他の部品の上面の近くで離すと、ちょうどその上に乗る位置へ吸い付く。垂直・水平から ±5° 以内なら、まっすぐに補正する。吸着が働くのは置くときだけで、レース中は普通の物理 | DES-09 | 8 | `tests/editor/placement.test.ts`, `tests/editor/store.test.ts` | - |
| REQ-EDT-07 | 重なり: 自由部品が他の部品と重なる置き方はできないようにする（物理の破綻を防ぐため）。固定部品同士（力部品、スタート、ゴールを含む）は重ねて置ける。石の板を重ねてV字やじょうごを作れるようにするため（設計者の判断） | DES-09 | 8 | `tests/editor/placement.test.ts`, `tests/editor/store.test.ts` | - |
| REQ-EDT-08 | ゴースト: 部品を置いた・動かした直後に、マーブルなしで約2秒分の物理を裏で試算する。動いてしまう部品があれば、落ち着く先の姿を半透明で表示し ⚠ を付ける。直すか、わざとそのままにするかは子どもが決める | DES-08, DES-15 | 7, 9, 10, 15 | `tests/editor/store.test.ts`, `tests/sim/ghosts.test.ts`, `e2e/editor.spec.ts` | - |
| REQ-EDT-09 | 大砲の玉の通り道: コース作り中、各大砲から撃ち出された玉が通る範囲を半透明の帯で見せる。帯の幅は、レースで玉ごとに変わる速さのばらつき（REQ-PRT-07）の分。他の部品とのぶつかりは考えない（左右の壁と落下の線で止める）。大砲を動かしている・回している間も、今の位置と向きで描き直す（改訂2） | DES-08, DES-15 | 21b | `tests/app/raceScreen.dom.test.ts`, `tests/editor/controller.dom.test.ts`, `tests/render/cannon.test.ts`, `tests/sim/ghosts.test.ts` | MC-18 |
| REQ-RAC-01 | マーブルは8個。大きさと重さは同じで、色だけが違う | DES-02, DES-07 | 2, 6 | `tests/model/course.test.ts`, `tests/sim/raceSim.test.ts` | - |
| REQ-RAC-02 | カメラ: 走行中（ゴールも失格もしていない）のマーブル全員が入るように、自動で移動・ズームする。広がりすぎてズームの限界を超えたら、一番多くのマーブルが固まっている場所を映す。ゴール・失格したマーブルはカメラの対象から外す。広いコースでは上下左右に追う（改訂1）。レースの画面は、録画するかどうかによらず、いちばん寄っても縦横 2 画面分の広さを映す（改訂3。前の縦横 2 倍） | DES-13 | 11 | `tests/race/camera.test.ts` | MC-19 |
| REQ-RAC-03 | 最初のマーブルがゴールしたら、ゴールの瞬間を約2秒見せてから、残りのマーブルへカメラを移す | DES-13 | 11 | `tests/race/camera.test.ts` | - |
| REQ-RAC-04 | 子どもは指でカメラを動かせる（ドラッグ、ピンチ）。数秒触らなければ自動カメラに戻る | DES-13 | 11, 16 | `tests/race/camera.test.ts`, `e2e/race.spec.ts` | - |
| REQ-RAC-05 | 画面表示: ゴールした順にマーブルの色を並べる。途中順位は出さない（曲がりくねったコースでは先頭の判定が不正確になるため） | DES-12, DES-14 | 16, 32 | `e2e/race.spec.ts` | MC-24 |
| REQ-RAC-06 | 失格: 一番下の部品より下に落ちた（改訂1）/ 10秒間動かない | DES-03, DES-07 | 6, 8b | `tests/model/course.test.ts`, `tests/sim/raceSim.rules.test.ts`, `tests/sim/raceSim.test.ts` | - |
| REQ-RAC-07 | 「おわり」ボタン: いつでも押せる。未ゴールのマーブルは順位なし（力部品の間で延々と往復するマーブルへの対策） | DES-07, DES-14 | 6, 16 | `tests/sim/raceSim.rules.test.ts`, `tests/sim/raceSim.test.ts`, `e2e/race.spec.ts` | - |
| REQ-RAC-08 | 全員がゴールか失格になるか、「おわり」を押すと結果画面。結果画面から「もう一回」（同じコースで、新しい微小ランダムで再レース）か、編集に戻る | DES-12, DES-14 | 16 | `tests/app/resultOverlay.test.ts`, `e2e/race.spec.ts` | - |
| REQ-RAC-09 | 編集に戻ると、すべての部品は置いた位置に戻る（提案・異論なし） | DES-14 | 16 | `e2e/race.spec.ts` | - |
| REQ-RAC-10 | 音: ぶつかったときのコツン音、ゴールのファンファーレ（提案・異論なし） | DES-16 | 4, 6, 17, 20 | `tests/audio/sound.test.ts`, `tests/physics/forces.test.ts`, `tests/physics/world.test.ts`, `tests/sim/raceSim.rules.test.ts`, `tests/sim/raceSim.test.ts`, `e2e/editor.spec.ts`, `e2e/race.spec.ts` | MC-04 |
| REQ-RAC-11 | スピード感: マーブルが転がる速さを感じられることを大事にする（依頼者の要望、改訂1）。速めの物理、なめらかな描画、速さが目に見える表現（流れる背景の模様、マーブルの回転と残像）、進む先を映すカメラで実現する（手段と値は設計者の判断。実機で子どもと調整する） | DES-02, DES-05, DES-06, DES-13, DES-14, DES-15 | 8b, 10, 11, 16 | `tests/physics/speed.test.ts`, `tests/race/camera.test.ts`, `tests/race/loop.test.ts`, `tests/sim/raceSim.test.ts` | MC-13 |
| REQ-RAC-12 | 動画記録の開始: コース作り画面の「どうが」で記録を ON/OFF できる（ON は次に開いたときも ON のまま）。ON で走らせると、レース画面で 3, 2, 1 を数えてからスタートする。数字は 1 つずつ素早くズームイン・アウトしながら消える。OFF のときは今までどおりすぐスタートする（改訂2）。ボタンには ON/OFF の印（● / ○）に加えて、「とる」「とらない」の文字も出す（改訂3） | DES-12, DES-14, DES-21 | 22, 23, 31 | `tests/app/copy.test.ts`, `tests/app/editorScreen.dom.test.ts`, `tests/app/raceScreen.dom.test.ts`, `tests/race/countdown.test.ts`, `tests/race/recorder.test.ts`, `tests/render/countdownDraw.test.ts`, `tests/storage/prefs.test.ts`, `e2e/video.spec.ts` | MC-15, MC-19, MC-24 |
| REQ-RAC-13 | 動画記録の範囲: カウントダウンの始まりから、結果画面を出して 2 秒後までを、音つきで 1 本の動画に記録する（全員がゴール・失格した場合も、「おわり」を押した場合も同じ）。動画にはレースの画面、ゴールした順の色の丸、結果（「けっか」と順位の色の列）が映る。記録は最長 10 分（横向きの間・アプリが隠れている間は数えない）。10 分たったらそこで記録を止め、レースはそのまま続く。止めた動画は結果画面から保存できる（改訂2） | DES-14, DES-16, DES-21 | 22, 23, 31 | `tests/app/raceScreen.dom.test.ts`, `tests/audio/sound.test.ts`, `tests/race/recorder.test.ts`, `tests/render/videoFrame.test.ts`, `e2e/video.spec.ts` | MC-15, MC-16, MC-24 |
| REQ-RAC-14 | 動画の保存: 記録が終わると、結果画面の「どうがを ほぞん」で端末に保存できる。iPhone は共有の画面から写真に、Windows の PC はダウンロードフォルダに入る。保存しないまま「もういっかい」や「なおす」を押すと、その動画は消える（改訂2）。記録が終わるまで（結果のあとの 2 秒と、端末が動画を仕上げる時間）は、ボタンに「どうがを じゅんびちゅう」と出して押せないようにする（改訂3） | DES-12, DES-21 | 22, 23 | `tests/app/copy.test.ts`, `tests/app/raceScreen.dom.test.ts`, `tests/app/resultOverlay.test.ts`, `tests/app/saveVideo.test.ts`, `tests/race/recorder.test.ts`, `e2e/video.spec.ts` | MC-15, MC-16, MC-19 |
| REQ-TEC-04 | Web アプリ。ホーム画面に追加でき、オフラインで動く | DES-18 | 18, 32 | `e2e/pwa.spec.ts` | MC-06 |
| REQ-TEC-05 | 配信: 依頼者の GitHub アカウントの GitHub Pages に、公開 URL で置く（HTTPS）。URL は今後変えない前提 | DES-19 | 19, 20 | - | MC-05 |
| REQ-TEC-06 | 言語は TypeScript（設計者の判断） | DES-01 | 1, 20 | - | MC-08 |
| REQ-TEC-07 | 物理エンジンの条件（設計者の判断）: 積み重ね（ドミノ）が安定する、連続衝突判定で速い物体のすり抜けを防げる、静止した物体のスリープ、回転ジョイント（くぎ）がある。候補は Rapier（2D） | DES-05 | 4 | `tests/physics/world.test.ts` | - |
| REQ-TEC-08 | コースの保存形式は、将来アカウントでの同期やストアアプリ化に持っていける形にする | DES-03, DES-17 | 2, 12, 20 | `tests/model/course.test.ts`, `tests/storage/autosave.test.ts`, `tests/storage/repository.test.ts` | MC-07 |
| REQ-TEC-09 | コースの書き出し・読み込みは入れない。ほかの人との共有は考えず、自分の端末で保存して開ければ足りる（依頼者、改訂4）。端末内の保存データは URL ごとに分かれ、iPhone では Safari とホーム画面版でも別になる。これは案内で伝える（REQ-APP-03）。将来ストアアプリにすると、Web 版で作ったコースは移らない。そのときに改めて決める。子どもにはホーム画面版を使ってもらう（設計者の判断） | DES-17 | 20 | - | MC-09 |
| REQ-APP-01 | ホーム画面に追加の案内: スマホのブラウザで開くと、開くたびに最初に案内を出す。ホーム画面版と PC では出さない。案内は「このまま あそぶ」（iPhone は「ためしに あそぶ」。改訂5）で閉じて、ブラウザのまま遊べる。案内を開き直すボタンは置かない（開き直すたびに出るため。改訂9） | DES-22 | 24, 32, 35 | `tests/app/appEnv.test.ts`, `tests/app/installGuide.test.ts`, `tests/app/listScreen.test.ts`, `e2e/install.spec.ts` | MC-20, MC-21 |
| REQ-APP-02 | Android の追加: 案内に、Chrome のメニューから追加する手順（右上の ︙ から「ホーム画面に追加」または「アプリをインストール」）を文で示す。アプリの中に追加のボタンは置かない（改訂9。Chrome がページからインストールの確認を出せるのは、そのページで 1 回以上タップし、30 秒以上見たあとだけで、開いてすぐの案内では出せないため）。案内を開いている間に入れ終わったら「ホーム画面のアイコンから開いてください」と出す | DES-22 | 24, 35 | `tests/app/appInstalled.test.ts`, `tests/app/installGuide.test.ts`, `e2e/install.spec.ts` | MC-21 |
| REQ-APP-03 | iPhone の追加: アプリから追加させる仕組みが iPhone にはないので、「遊ぶ前に、ホーム画面に追加してください」と頼み、手順（共有ボタン →「ホーム画面に追加」→「追加」→ ホーム画面のアイコンから開く。共有ボタンが見えなければ「…」の中）を絵と文で示す。「ためしに作ったコースは、引き継がれません。」も目立たせて書く。保存場所が別という理由は、伝わりにくいので書かない（依頼者と決めた、改訂5） | DES-22 | 24 | `tests/app/appEnv.test.ts`, `tests/app/installGuide.test.ts`, `e2e/install.spec.ts` | MC-20 |
| REQ-APP-04 | 案内の言葉: 案内はおうちの方向けなので、ふつうの日本語（漢字を含む）で書く。端末のメニューの名前（「ホーム画面に追加」など）と同じ言葉を使うため。子どもが使うホーム画面版には出ないので、REQ-ENV-01 の例外にする（設計者の提案） | DES-22 | 24 | `tests/app/installGuide.test.ts` | MC-20 |
| REQ-APP-05 | 全画面: Android のホーム画面版は、上の時計の列と下の操作バーも消した全画面で開く。Android のブラウザで「このまま あそぶ」を押すと全画面にし、全画面から抜けたら、次に画面に触れたとき全画面に戻す。iPhone のホーム画面版は今のまま（ブラウザの部分は出ない）。iPhone のブラウザでは全画面にできないので、案内で代える | DES-18, DES-22 | 25 | `tests/app/fullscreen.test.ts`, `e2e/install.spec.ts`, `e2e/pwa.spec.ts` | MC-21 |
| REQ-APP-06 | 戻る操作を受け止める: どの画面でも、端末やブラウザの「戻る」（Android の戻るジェスチャー・戻るボタン、iPhone Safari の左端からのスワイプ）では画面が変わらず、アプリも閉じない。画面の行き来はアプリの中のボタンだけで行う。Android のホーム画面版は、ホームへ戻るジェスチャーで閉じる（設計者の提案）。ただし、画面に触れずに続けて戻ると、2 回目は受け止められない（ブラウザの決まり。触れるたびに受け止め直す。依頼者に説明済み） | DES-01, DES-22 | 26 | `tests/app/backGuard.test.ts`, `tests/app/router.test.ts`, `e2e/back.spec.ts` | MC-20, MC-21 |
| REQ-LNG-01 | 言語の選び方: 起動のときに 1 回、端末の言語設定（`navigator.languages` の先頭）で決める。先頭が日本語（ja、ja-JP など）なら日本語、それ以外は英語。言語の情報がなければ日本語。国や場所では決めない（日本語の端末を海外へ持っていっても日本語のまま）。切り替えのボタンは付けない。確認用に、アドレスの末尾の `?lang=en`・`?lang=ja` で決められる（設計者の提案） | DES-23 | 28 | `tests/app/lang.test.ts`, `e2e/lang.spec.ts` | MC-22, MC-23 |
| REQ-LNG-02 | 英語の画面: 英語のときは、子どもが見る文字（一覧・コース作り・レース・結果、動画の中の結果の見出し）をすべて英語にする。短くやさしい単語だけを使い、長い文は使わない。絵と数字は変えない。英語の文字が、ボタンや列からはみ出さない | DES-23 | 28, 29 | `tests/app/copy.test.ts`, `tests/app/editorScreen.dom.test.ts`, `tests/app/lang.test.ts`, `tests/render/videoFrame.test.ts`, `e2e/lang.spec.ts` | MC-22 |
| REQ-LNG-03 | 英語の案内: おうちの方向けの案内（ホーム画面に追加）も英語にする。ボタンやメニューの名前は、英語の iPhone・Android の画面の言葉に合わせる（Share、Add to Home Screen、Add、Install app など） | DES-23 | 28, 29 | `tests/app/installGuide.test.ts`, `tests/app/lang.test.ts`, `e2e/install.spec.ts` | MC-22, MC-23 |
| REQ-LNG-04 | 名前と保存データ: アプリ名は英語で「Marble Run」（設計者の提案）。ページのタイトル、`<html lang>`、iPhone のホーム画面の名前、マニフェストの名前も、言語に合わせる。コース・保存データ・動画のファイル名は、言語によらず同じ（言語を変えても同じコースが出る） | DES-23 | 28, 29 | `tests/app/lang.test.ts`, `e2e/lang.spec.ts` | MC-22, MC-23 |

## 抜け

なし
