# マーブルラン・ファクトリー 技術設計書

- 日付: 2026-12-12
- 入力: `docs/superpowers/specs/2026-12-12-marblerun-factory-design.md`（要件 ID の定義元）
- 出力先: `docs/superpowers/plans/2026-12-12-marblerun-factory.md`（各タスクが DES ID を参照）

各設計要素（DES）は「要件:」に満たす要件 ID、「モジュール:」に実装ファイルを持つ。`scripts/trace.mjs` がこの2行を読み、要件 → 設計 → ファイル → タスク → テストの対応を検証する。行の書式を変えないこと。

---

### DES-01 全体構成

- 要件: REQ-TEC-01, REQ-TEC-06, REQ-GEN-01, REQ-APP-06
- モジュール: `src/app/main.ts`, `src/app/router.ts`

TypeScript（strict）＋ Vite のシングルページ Web アプリ。フレームワークなし（DOM を直接扱う）。層は次のとおりで、上の層だけが下の層を使う。

1. `app/`（画面、DOM、ルーティング）
2. `editor/`（編集の状態とジェスチャ）、`race/`（カメラ、進行ループ）、`render/`（Canvas 描画）、`audio/`、`storage/`
3. `sim/`（レース、ゴースト）
4. `physics/`（Rapier ラッパー、力部品、形状クエリ）
5. `model/`（コースのデータと幾何）、`config.ts`（定数）

`model/` `physics/` `sim/` `editor/store.ts` `editor/placement.ts` `editor/gestures.ts` `race/camera.ts` `race/loop.ts` は DOM に触れない純粋なモジュールで、Node 上の Vitest で検証する。画面は3つ（コース一覧、コース作り、レース）＋結果オーバーレイ。`router.ts` が切り替える。画面を移っても履歴は足さず、URL のハッシュを書き換えるだけにする（改訂4）。ハッシュを手で書き換えたときは、今と違う画面なら開く。端末やブラウザの「戻る」は DES-22 の BackGuard が受け止める。レース画面は部品の入力を受け付けない（REQ-GEN-01）。

### DES-02 座標系・単位・定数

- 要件: REQ-CRS-01, REQ-CRS-02, REQ-ENV-02, REQ-PRT-12, REQ-PRT-14, REQ-RAC-01, REQ-RAC-11
- モジュール: `src/config.ts`

- 世界座標の単位は u。原点は世界（コースの広さ）の左上、**y は下向き**、角度はラジアンで時計回りが正（Canvas と同じ）
- 描画の基準倍率 `baseScale = 表示領域の短い辺(CSS px) / 9`（zoom 1 で短い辺に 9u が見える）。縦向きの画面は横 9u で、縦は端末の縦横比で変わる（393 × 852 なら約 19.5u）。横長の画面（テスト）は高さ基準のままで、数字は変わらない（改訂7。それまでは「横 16u × 縦 9u」の横向きで、高さ基準）
- 世界の広さは横 10 画面 × 縦 20 画面 = 160u × 180u で固定（REQ-CRS-02）。データ量と計算量を決めるのは部品の数で、広さ自体には費用がかからない
- 調整用の定数はすべて `config.ts` に置く（値は計画の Global Constraints 参照）。素材（摩擦 0.4、反発 0.3）は全部品とマーブルで共通（REQ-PRT-12）。マーブルの密度 3、部品の密度 1 で、マーブルがドミノ（0.15×1.2u）を倒せる重さの比にする（REQ-PRT-14）
- スピード感（REQ-RAC-11）のため重力は 40 u/s²（改訂1: 25 から。実寸換算よりは遅いが、子どもが目で追える範囲で速め）。力部品の速さは √(40/25) 倍に上げ、跳ぶ高さと届く距離を変えない。最終値は実機で子どもと調整する（MC-13）

### DES-03 コースのデータモデル

- 要件: REQ-PRT-01, REQ-PRT-02, REQ-PRT-03, REQ-PRT-09, REQ-PRT-10, REQ-PRT-11, REQ-CRS-02, REQ-TEC-08, REQ-RAC-06, REQ-PRT-13
- モジュール: `src/model/types.ts`, `src/model/course.ts`

```ts
type Vec2 = { x: number; y: number };
interface Pose { x: number; y: number; angle: number }            // 中心位置
interface PartCommon extends Pose { id: string; w: number; h: number }
interface ShapePart extends PartCommon { kind: 'shape'; shape: 'rect'|'circle'|'triangle'; mobility: 'fixed'|'free'; nails: Vec2[] } // nails はローカル座標、free のときだけ
interface ForcePart extends PartCommon { kind: 'spring'|'cannon'|'fan' }  // 常に固定
interface MarkerPart extends PartCommon { kind: 'start'|'goal' }
type Part = ShapePart | ForcePart | MarkerPart;
interface Course { schemaVersion: 1; id: string; seq: number; width: number; height: number; parts: Part[]; createdAt: number; updatedAt: number }
```

- `mobility` は作成時に決まり、更新で変えられない（REQ-PRT-01。ストアが拒否する）
- `width` `height` は世界の広さ（新規は 160 × 180）。新規コースにはスタート（中心 x=80, y=3。上部中央）とゴール（x=80, y=21。スタートの画面2枚分下）が入る（改訂1）。どちらも移動のみ可能で、大きさ・角度は変えられず、消せない（大きさ固定は作る人に任された点の決定）
- 大きさは縦横別々に 0.2〜9u に制限する。円は w≠h のとき楕円になる
- `schemaVersion` と `parseCourse(unknown)` による検証を持ち、将来の移行や同期に備える（REQ-TEC-08）。コースは JSON にそのまま変換できる値だけを持つ
- 更新は不変（新しいオブジェクトを返す）。ストアは前の状態を履歴に積むだけでよい
- データ構造（改訂1）: 世界はほとんどが空白なので、マス目やタイルは持たず、部品の一覧（世界座標の中心・大きさ・角度）だけを持つ。保存量と計算量は部品の数で決まり、広さに依らない。描画と当たり判定は部品ごとの外接矩形で画面内のものだけを選ぶ（数百個なら毎回全件を調べても十分速いので、空間索引は持たない）
- `courseBounds(course)`: 全部品（スタート・ゴールを含む）の外接矩形。`courseBottom(course)` はその下端で、「一番下の部品の下端」として落下の判定に使う（REQ-RAC-06, REQ-PRT-13。DES-05, DES-07）。見て回れる範囲（DES-15）もこれから作る
- 「のばす」（`extendCourse`）はなくす（改訂1）

### DES-04 形状と幾何

- 要件: REQ-PRT-02, REQ-PRT-03, REQ-PRT-11, AG-01
- モジュール: `src/model/geometry.ts`, `src/physics/colliders.ts`

- ローカル形状（中心原点、y 下向き）:
  - rect: 4頂点。triangle: 頂点 (0,−h/2), (w/2,h/2), (−w/2,h/2)（上向き二等辺）
  - circle: w=h なら真円、それ以外は 32 頂点の凸多角形（楕円）
  - 力部品とマーカーは本体を rect として扱う
- `colliderSpec(part)` は Rapier に依存しない形状記述（cuboid / ball / convex）を返す。物理とクエリの両方がこれを使う
- `pointInPart(part, p, tol)` は許容距離つきの当たり判定。細いドミノ（0.15u ≒ 6px）でも 6歳の指で選べるように、画面上 10px 分の許容を与える（AG-01）

### DES-05 物理ワールド

- 要件: REQ-PHY-01, REQ-PHY-03, REQ-PHY-04, REQ-PRT-02, REQ-PRT-03, REQ-PRT-04, REQ-PRT-12, REQ-PRT-13, REQ-PRT-14, REQ-CRS-03, REQ-TEC-07, AG-03, REQ-RAC-11
- モジュール: `src/physics/rapier.ts`, `src/physics/world.ts`, `src/physics/colliderDesc.ts`

- エンジンは `@dimforge/rapier2d-compat`（WASM 同梱、`init()` が1回必要）。重力 (0, 40)（改訂1）、固定ステップ 1/120 秒
- 部品はすべて役割なしの剛体（REQ-PHY-01）。固定部品と力部品は fixed 剛体、自由部品は dynamic 剛体。全マーブルが1つのワールドを共有する（REQ-PHY-04）
- 衝突グループ（REQ-PHY-03）: MARBLE / PART / WALL / SENSOR の4ビット。マーブルは PART・WALL・SENSOR とだけ当たり、マーブル同士は当たらない
- マーブルと自由部品は連続衝突判定（CCD）を有効にする（AG-03, REQ-TEC-07）
- 左右の壁: x=0 と x=width（世界の左右の端）に見えない固定コライダー。y は −20 から height+5 まで（REQ-CRS-03）
- くぎ: くぎ1本ごとに、くぎ位置に置いたコライダーなしの固定アンカーと自由部品を回転ジョイントでつなぐ（REQ-PRT-04）。本数制限なし（2本以上なら実質固定。作る人に任された点の決定）
- 自由部品の中心が y > courseBottom(元のコース)+5 になったら剛体ごと消す（REQ-PRT-13。改訂1: 世界の底ではなく一番下の部品の下端が基準）。床の上で止まった部品は残る
- スタートはコライダーを持たない（出発位置の目印）。ゴールはセンサー
- `step()` は1ステップ進め、その間のイベント（マーブルと部品の接触開始と速さ、ゴールのセンサーに入ったマーブル、力部品の発動）を返す

### DES-06 力部品

- 要件: REQ-PHY-02, REQ-PRT-05, REQ-PRT-06, REQ-PRT-07, REQ-PRT-08, REQ-RAC-11
- モジュール: `src/physics/forces.ts`

力を生むのはこの3つだけ（REQ-PHY-02）。どれも fixed 剛体（REQ-PRT-05）で、dynamic な物体（マーブル、自由部品）すべてに作用する。

- **ばね**（REQ-PRT-06）: 本体＋上面（ローカル −y 側）に厚さ 0.15u のセンサー。物体が入った瞬間、速度の法線成分を捨てて、法線方向に 20 u/s（改訂1: 16 から）を与える。同じ物体へは 0.2 秒の間隔をあける
- **大砲**（REQ-PRT-07。改訂2）: 砲口はローカル +x。本体は solid。取り込みのセンサーは筒全体を囲む箱（ローカル中心 (0, 0)、半分の大きさ (w/2 + 0.25, h/2 + 0.25)。0.25 はマーブルの半径 0.22 より大きく、撃ち出す位置までの 0.3 より小さい）。中心がこの箱に入った（= 筒に触れた）、外接半径 0.6u 以下の dynamic な物体を取り込む（くぎのある自由部品は取り込まない）。取り込んだ物体は剛体を無効にし（`setEnabled(false)`。ぶつからず、重力も受けない）、筒の中心に置く。0.5 秒（60 ステップ）ためたら剛体を戻し、砲口の先（ローカル (w/2 + 0.3, 0)。取り込みの箱の外）へ移して砲口方向に 23 u/s（改訂1: 18 から）で撃ち出す。角速度は 0。発射のイベント（launch）は撃った時に出す。撃った物体は、撃った時から 0.25 秒は同じ大砲に取り込まれない。いくつ取り込んでも、それぞれ取り込んだ時から 0.5 秒後に、取り込んだ順に撃つ。ためている物体は描かず、大砲を震わせる（DES-15）。レースでは弾ごとに、速さを ±3% の範囲で 0.1% 刻み（61 段階）にレースの種から一様にずらす。向きはずらさない（同じ大砲から出たマーブルに少しずつ差がつく。エディタの下見はずらさない。値はコードの固定値で、遊ぶ人は変えられない）。大砲は筒の長さより高くできない（h ≤ w。縮めると正方形で止まる）。絵の飾り（砲口・軸）は短い辺に合わせて小さくなり、筒からはみ出さない
- **扇風機**（REQ-PRT-08）: 風向きはローカル +x。前面から長さ 4u、幅 h のセンサー。範囲内の物体に、毎ステップ 加速度 48×(1 − 前面からの距離/4) u/s²（改訂1: 30 から）相当の力積を与える
- 大きさを変えても強さは変わらない（ばねの面、大砲の筒、扇風機の風の幅だけが変わる）

### DES-07 レースシミュレーション

- 要件: REQ-PHY-05, REQ-RAC-01, REQ-RAC-06, REQ-RAC-07, REQ-PRT-09, REQ-PRT-10, AG-04
- モジュール: `src/sim/rng.ts`, `src/sim/raceSim.ts`

- マーブル8個、半径 0.22u、同じ密度。色は固定8色（REQ-RAC-01）
- 出発位置: スタートの中心を通る横一列に 0.6u 間隔。各マーブルの x, y に一様乱数 ±0.01u を足す（REQ-PHY-05）。乱数は注入可能（テストでは種付き `mulberry32`、本番は種に `Date.now()`）。同じ種なら同じ結果
- 状態: running → finished（ゴールに触れた順に順位）/ out（落下 or 停止）/ unranked（「おわり」時点で走行中）
- 失格（REQ-RAC-06）: 中心が y > courseBottom(コース)+2 → out(fell)（改訂1: 一番下の部品の下端が基準）。速さ < 0.05 u/s が連続 10 秒 → out(stuck)
- ゴール・失格したマーブルは剛体を消す
- 大砲がためているマーブル（DES-06）は走行中のまま。位置は筒の中心、速度は 0 で、`MarbleView.inCannon` が true（描かない。改訂2）
- `isOver()`: running が0。`end()`: running を unranked にして結果を返す（REQ-RAC-07）。これでどんなコースでもレースは必ず終わる（AG-04）

### DES-08 ゴースト

- 要件: REQ-EDT-08, REQ-EDT-09, AG-02, REQ-ENV-04
- モジュール: `src/sim/ghosts.ts`

- マーブルなしでコースのワールドを作り、2秒分（240 ステップ）進める。力部品も働く
- 自由部品ごとに初期姿勢と比べ、位置が 0.05u より大きく、または角度が 3° より大きく変わったら「動く部品」として最終姿勢を返す。コース外へ落ちて消えたら姿勢は null
- 編集コマンドが成功するたびに同期的に再計算する（ドラッグ中は計算しない）。部品 150 個で 200ms 以内を性能の目安とする（REQ-ENV-04）
- これにより、レース開始時に勝手に動く部品は編集中に必ず予告される（AG-02）
- 大砲の通り道（改訂2。REQ-EDT-09）: `cannonPath(part, course)` が、砲口の先（DES-06）から砲口方向へ、速さ CANNON_SPEED×(1 − 0.03)（遅い）と ×(1 + 0.03)（速い）で撃った玉の軌跡を返す。物理と同じ積分で求める（Rapier は 1/120 秒のステップを PHYSICS_SUBSTEPS（4）個の小刻みに分け、小刻みごと〔h = 1/120 ÷ 4〕に v += g·h のあと x += v·h。1/120 秒ごとの 1 回だけだと、本物の玉から 1 秒で 0.1u ほどずれる。空気抵抗なし）。点は 4 ステップごとに残す。他の部品とはぶつからない。玉の中心が左右の壁（x = 0, 幅）に届くか、落下の線（courseBottom + 2。DES-07）を越えるか、4 秒たったら止める。部品の数によらない軽い計算なので、ゴーストの再計算とは別に、描くたびに計算する

### DES-09 吸着・配置検証

- 要件: REQ-EDT-06, REQ-EDT-07, REQ-PRT-04, REQ-CRS-03
- モジュール: `src/editor/placement.ts`, `src/physics/query.ts`

`placePart(course, candidate)` の手順:

1. 角度（自由部品のみ）: 0°/90°/180°/270° から ±5° 以内ならその角度にする（REQ-EDT-06）
2. コース内に収める: 外接矩形が x∈[0,width], y∈[0,height]（世界の広さ）に収まるよう中心を動かす（全部品。REQ-CRS-03）
3. 下方向の吸着（自由部品のみ）: 下へ最大 0.3u 形状を投げ、他の部品に当たればその距離 −0.002u だけ下げる。最初から少しめり込んでいれば、0.02u 刻みで最大 0.3u 持ち上げて解消してから投げる
4. 重なり（REQ-EDT-07）: 自分か相手のどちらかが自由部品である重なりがあれば `{ ok: false, reason: 'overlap' }`。固定部品同士（力部品・スタート・ゴールを含む）は重なってよい

`placeNail(course, point)`: 点を含む一番上の自由部品を探し、ローカル座標でくぎを返す。なければ `no-free-part`（REQ-PRT-04）。

`query.ts` は部品群から問い合わせ専用の Rapier ワールドを作り、`castDown` と `intersects` を提供する（スタートも矩形として含める）。

### DES-10 編集ストア

- 要件: REQ-EDT-04, REQ-EDT-05, REQ-PRT-01, REQ-PRT-09, REQ-PRT-10, REQ-CRS-04
- モジュール: `src/editor/store.ts`

- コース・選択・ゴーストを持つ。変更はコマンド（add / update / delete / addNail / moveNail / deleteNail）経由だけ（改訂1: extend はなくす）
- add・update は `placePart` を通す。update で kind・shape・mobility を変えるものは拒否（REQ-PRT-01）。スタート・ゴールは位置だけ反映し、削除は拒否（REQ-PRT-09, 10）
- 成功したら変更前のコースを履歴に積み（最大 50）、ゴーストを再計算し、保存を依頼する（REQ-CRS-04）。`undo()` で1つ戻す（REQ-EDT-04）
- 編集中は物理を進めない。ストアは姿勢を変えない（REQ-EDT-05）

### DES-11 編集ジェスチャ

- 要件: REQ-EDT-02, REQ-EDT-03, REQ-CRS-01, AG-01
- モジュール: `src/editor/gestures.ts`, `src/render/handles.ts`, `src/editor/controller.ts`

- `GestureRecognizer`（純粋）: Pointer Events の標本を受け、tap / dragStart / dragMove / dragEnd / dragCancel / pinch の意図を出す。6px 動くまではタップ扱い。2本目の指が触れたら進行中のドラッグを取り消してピンチにする
- 当たり判定の優先順: 選択中の部品のハンドル（と、その部品のくぎ）→ 選択中のくぎ → 部品（上にあるもの優先）→ 何もない所。ハンドルとくぎの当たり半径は 28px（AG-01）
  - ハンドル（🗑・↻・四すみ）と、選択中の部品のくぎは同じ段で、指に一番近いものが勝つ。ちょうど同じ距離なら 🗑 → ↻ → 四すみ → くぎ → 部品の中心 の順（Task 14 の修正: 右上の角を狙った指が 🗑 に取られて部品が消えるのを防ぐ）
  - 指が選択中の部品の輪郭から 10px（`PART_HIT_TOLERANCE_PX`）以内にあるときは、部品の中心も「動かす」候補として同じ段に加わる（小さい部品でも四すみに覆われず動かせる。許容は選んでいない部品と同じ）
  - くぎは「部品を先に選び、あとでくぎ」: 選んでいない部品のくぎは当たりの対象にしない。触れれば部品に当たり、タップで部品を選び、ドラッグで部品を動かす（開いたときの縮尺では、中心にくぎを打った標準の板は幅が 36px ほどしかなく、くぎが 28px の範囲で板まるごとを覆って、板を選べず・動かせなくなるため）。部品を選んでいる間は、その部品のくぎの近くへのタップがそのくぎを選ぶ（`{kind:'nail'}`）。同じ場所からのドラッグは、くぎの上からでも部品を動かす（くぎは部品に付いてくる）
  - くぎを選んでいる間は、そのくぎが 28px 以内で最初の候補になる。ドラッグで動かし、部品の外へ引っぱり出すと抜く。部品のほかの場所へのタップは部品を選び直し、何もない所へのタップは選択を外す
  - スタート・ゴールは動かすだけなので、ハンドルを出さない
- ハンドル位置（`render/handles.ts`。描画と当たり判定の両方が使うので描画層に置く）: 選択枠の四すみ、上辺中央から 36px 上に ↻、右上の外側に 🗑。🗑 と ↻ は、画面（表示領域）の端から `HANDLE_EDGE_PX`（22px）より内側に収める（部品が端にあっても指で押せる。改訂7）。選択枠は、部品のローカルの軸ごとに、画面上の半分の大きさが 28px（`SELECTION_MIN_HALF_PX`）を下回らない（数 px の部品でも、四すみ・↻・🗑 が指の届く間隔に離れる。大きい部品はそのまま）
- `controller.ts`（DOM）: 意図を、プレビュー表示とストアのコマンドに変える。部品のドラッグは選択していなくてもすぐ動かせる。四すみは反対側の角を固定して縦横別々に大きさを変える。↻ は中心からの角度で回す。何もない所のドラッグは上下左右のスクロール、ピンチは拡大縮小（0.25〜2倍。改訂1）。表示は見て回れる範囲（DES-15）からはみ出さない
- トレイ（REQ-EDT-02）: タイルを押すと新しい部品が指に付いてくる。コースの上で離すと add、トレイの上で離すと取り消し。くぎのタイルは addNail
- 拒否されたら部品を元の位置へ戻し、短く揺らす

### DES-12 画面と文言

- 要件: REQ-ENV-01, REQ-ENV-02, REQ-EDT-01, REQ-EDT-02, REQ-RAC-05, REQ-RAC-08, REQ-RAC-12, REQ-RAC-14, REQ-GEN-01
- モジュール: `src/app/copy.ts`, `src/app/listScreen.ts`, `src/app/editorScreen.ts`, `src/app/raceScreen.ts`, `src/app/resultOverlay.ts`, `src/app/style.css`

- 文言はすべて `copy.ts` に置き、ひらがな（と長音「ー」、空白、句読点）だけにする（REQ-ENV-01）。例外は、ブラウザで開いたときだけ出る、おうちの方向けの案内で（一覧の「ホーム画面に追加」は改訂9で外した）、`guideCopy.ts` の `GUIDE_COPY` に置き、漢字を使う（REQ-APP-04。DES-22）。スタート・ゴールは文字なしで 🚩 🏁 のアイコン。コース名は番号（`seq`）
- 言語（改訂6）: `COPY` は、日本語の表 `COPY_JA` と英語の表 `COPY_EN` のうち、今の言語の値が入った 1 つのオブジェクト（DES-23）。日本語はひらがなだけで、例外は縦向きの案内の「スマホ」（カタカナ。REQ-ENV-01）
- 一覧: 「あたらしく つくる」、正方形のサムネイルとその下の番号の帯のカードを、画面の幅いっぱいに、入るだけの列で並べる（`repeat(auto-fill, minmax(min(180px, 2 列の幅), 1fr))`: カードの幅 180px 以上、少なくとも 2 列。スマホの縦向きは 2 列。下は縦にスクロール。改訂8。改訂7では縦長 9:16 のカードを決まった幅で横に並べていた）、✕ で削除（確認「けしても いい？」）。サムネイルのないコース（作れなかった・改訂8より前の横長や縦長しかない）は、一覧を開いたときにその場で作って保存し、カードに出す
- コース作り（縦向き。改訂7）: 上の行（左から ＜ もどる、番号、↶ もどす。右寄せで ● どうが、▶ はしらせる）（REQ-EDT-01）、中央に Canvas、下にトレイ（上にタブ うごかない / うごく / ちから を横に 3 つ、その下にタイルを横に並べる）（REQ-EDT-02）。「のばす」はない
- レース: 左上に「おわり」、その下にゴールした順の色の丸の列（途中順位は出さない。REQ-RAC-05。改訂7で、上辺の列から「おわり」の下に変えた）。部品への入力は受け付けない（REQ-GEN-01）
- 結果: 「けっか」、順位順の色の列（順位なし・失格は後ろに灰色で）、「もういっかい」「なおす」（REQ-RAC-08）
- 「● どうが」（改訂2。REQ-RAC-12）: 押すたびに ON/OFF が切り替わるボタン。ON は赤い ● と「とる」、OFF は灰色の ○ と「とらない」（「どうが」の下の文字。改訂3。ボタンの名前は「どうが」のままで、ON/OFF は aria-pressed で伝える）。状態は端末に覚えておく（`localStorage`。コースの保存ではないので `CourseRepository` は通さない）。この端末で動画を記録できない（DES-21 の `canRecord()` が false）ときはボタンを出さない
- 「どうがを ほぞん」（改訂2。REQ-RAC-14）: 動画を記録したレースの結果にだけ出す。記録が終わるまでは「どうがを じゅんびちゅう」と薄く出して押せない（結果のあとの 2 秒の記録と、端末が動画を仕上げる時間。改訂3）。できたら「どうがを ほぞん」にし、文字が短くなってもボタンの幅は変えない（となりのボタンが動かない）。記録に失敗したら消す。保存が終わる（共有の画面が閉じる・失敗する）までの押しは無視し、素早い 2 度押しで共有の画面が重ならないようにする。終わればまた押せる
- 横向きでは「スマホを たてむきに してね」を全面に出す（iOS は向きを固定できないため。REQ-ENV-02。改訂1で縦向きに出す形にし、改訂7で横向きに出す形に戻した）。レース・動画記録・指の操作は、横向きの間は止まる（`(orientation: landscape)` で判定）
- 画面の安全領域（iPhone のノッチ等）を CSS の `env(safe-area-inset-*)` で避ける。ページの拡大・スクロールは無効化する

### DES-13 レースカメラ

- 要件: REQ-RAC-02, REQ-RAC-03, REQ-RAC-04, REQ-RAC-11, AG-04
- モジュール: `src/race/camera.ts`

- 表示は中心 (cx, cy) と zoom（baseScale に対する倍率）。レース中は 0.25〜0.5（改訂3 で 0.5〜1.0 から半分にし、縦横 2 倍の広さを映す。いちばん寄って縦 18u。レースはこのいちばん寄った zoom で始まる）
- 目標: 走行中マーブルの外接矩形＋余白 1.5u が縦横とも収まる zoom と中心（REQ-RAC-02）。必要な zoom が 0.25 を下回るときは、zoom 0.25 で見える範囲（縦横）に入るマーブルが最も多い窓を選び、その窓に入るマーブルの外接矩形の中心を映す。窓の候補は、左端がいずれかのマーブルの x、上端がいずれかのマーブルの y にある窓（入りきる組は必ず候補に含まれ、切り替えの瞬間に画面が跳ばない）。同数なら下＝先へ進んだ側（入るマーブルの外接矩形の中心 y が大きいほう）（改訂1: 縦だけでなく横も。Task 11 の修正で窓の候補と映す中心を改めた）。ゲーム中は入力の数値が壊れていても（NaN・負の dt・大きさ 0 の画面）直前の表示を保つ
- 先読み（REQ-RAC-11。改訂1）: 自動のときは目標の中心を、走行中マーブルの平均速度 × 0.3 秒だけ進む方向へずらす（見える幅・高さの 1/4 まで）。速く走るほど前方が広く映り、背景が流れて速さが伝わる
- 最初のゴールから 2 秒はゴールを映す（REQ-RAC-03）
- 指で動かされたら（ドラッグ・ピンチ）手動にし、3 秒触られなければ自動に戻る（REQ-RAC-04）
- 目標へは `1 − exp(−6·dt)` でなめらかに寄せる（改訂1: 4 から。速いマーブルを見失わない）。表示は見て回れる範囲（DES-15）に収める
- 画面外でループするマーブルがいても、走行中である限りカメラが映す（AG-04）

### DES-14 レース画面の進行

- 要件: REQ-RAC-05, REQ-RAC-07, REQ-RAC-08, REQ-RAC-09, REQ-RAC-11, REQ-RAC-12, REQ-RAC-13, REQ-GEN-01, REQ-ENV-04
- モジュール: `src/race/loop.ts`, `src/app/raceScreen.ts`

- `requestAnimationFrame` ごとに経過時間を積み、1/120 秒ずつ `RaceSim.step()` を回す。1フレームの経過は 0.25 秒で頭打ち、最大 8 ステップ。上限に達したら余りは捨てる（復帰直後のワープと処理落ちの連鎖を防ぐ。REQ-ENV-04）
- 描画は端末のフレームごとに、直前と現在の物理状態を `acc / FIXED_DT` の比で補間して描く（120Hz の物理と 60/120Hz の画面のずれでカクつかない。REQ-RAC-11。改訂1）
- イベントで画面を更新: finish → 色の丸を追加（REQ-RAC-05）、hit → 音
- `isOver()` になってから 1.5 秒後、または「おわり」で `end()`（REQ-RAC-07）→ 結果（REQ-RAC-08）
- 「もういっかい」は同じコースから新しい種で RaceSim を作り直す。「なおす」は編集へ戻る。レースは元のコースを変えないので、部品は置いた位置のまま（REQ-RAC-09）
- 動画記録（改訂2）: レースを始めるときに「どうが」が ON で `canRecord()` なら、記録つきで始める（REQ-RAC-12）。進行は countdown → running → done。countdown の 3 秒は物理を進めず、カメラはスタートの表示のまま、数字を描く（DES-15）。終わったら時間を飛ばさずに running へ。OFF なら今までどおり running から
- 記録はカウントダウンの始まりに始め、結果を出してから 2 秒後に止める（全員がゴール・失格して 1.5 秒後の結果も、「おわり」の結果も同じ。REQ-RAC-13）。記録が 10 分に達したら、そこで止まる（レースは続く。DES-21）。待つ 2 秒は縦向きの間の時間で数え、横向きの間と、ページが隠れている間（`visibilitychange`）は記録も止める（動画に空白ができず、待つ 2 秒も進まない）。「もういっかい」「なおす」・画面を離れたときは、記録中なら止めて捨てる

### DES-15 描画

- 要件: REQ-PRT-02, REQ-PRT-03, REQ-CRS-01, REQ-CRS-02, REQ-CRS-03, REQ-EDT-03, REQ-EDT-08, REQ-EDT-09, REQ-RAC-11, REQ-ENV-04
- モジュール: `src/render/view.ts`, `src/render/textures.ts`, `src/render/renderer.ts`

- Canvas 2D。devicePixelRatio に合わせて解像度を上げる
- `view.ts`: 世界 ↔ 画面の変換（baseScale は表示の短い辺基準。改訂7）。見て回れる範囲 `explorableBounds(course)` = courseBounds を画面1枚分（横 16u・縦 9u）ずつ広げ、世界の広さで切ったもの。表示はこの範囲にクランプし、見える範囲のほうが大きい軸は中央に置く（REQ-CRS-01, REQ-CRS-02。改訂1）
- 背景（改訂1）: 世界座標に固定した模様（1u ごとの点、4u ごとの薄い線）をカメラに合わせて描く。カメラが動くと模様が流れ、速さが目に見える（REQ-RAC-11）。世界の外は暗い色で塗り、端がわかる（REQ-CRS-03）
- 描く部品は外接矩形が画面に入るものだけ（改訂1。REQ-ENV-04）
- 固定部品は灰色の石（グラデーション）、自由部品は木目（パターン）（REQ-PRT-02, 03）。力部品・スタート・ゴールは見本の絵柄
- 選択枠は青い点線＋ハンドル（REQ-EDT-03）。ゴーストは透明度 35% で最終姿勢に描き ⚠ を付ける。落ちて消える部品は元の位置に ⚠ と ↓（REQ-EDT-08）
- 編集中はスタートの中に8色のマーブルを並べて見せる
- 大砲の通り道（改訂2。REQ-EDT-09）: コース作りでだけ、各大砲の遅い軌跡と速い軌跡の間を半透明（透明度 25%）で塗り、両端の軌跡を玉の直径の太さの線でなぞる。部品より下、マーブルより下に描く。ドラッグ中の大砲は、指に付いている姿の位置と向きで描く（元の位置には描かない）
- 大砲のため（改訂2。REQ-PRT-07）: ためている大砲は、ためた時間に比例して大きくなる振れ幅（最大 0.04u、毎秒 14 回）で筒の向き（前後）に震わせて描く。ためている物体（マーブル・自由部品）は描かない
- カウントダウン（改訂2。REQ-RAC-12）: 画面の中央に白い太字の数字（濃い縁取り）を描く。大きさは表示の短い辺の半分 × 拡大率（改訂7: 高さの半分から変更）、透明度は DES-21 の `countdownFrame()` のとおり。記録する動画には描いた画面がそのまま映る
- マーブル（REQ-RAC-11。改訂1）: 色の球に、回転とともに回る白い筋を描き、転がっているのが見えるようにする。速さが 6 u/s を超えたら、直近 8 フレームの位置に薄くなる残像を描く
- `renderThumbnail(course, w, h)`: courseBounds（＋余白）を縮小して data URL（JPEG）にする。世界全体ではなく部品のある範囲を描く（改訂1）

### DES-16 音

- 要件: REQ-RAC-10, REQ-RAC-13
- モジュール: `src/audio/sound.ts`

- Web Audio で合成（音声ファイルなし）。コツン音は 40ms の短い音で、音量は衝突の速さに比例（0.05〜0.6）。衝突の速さは、ぶつかる直前（物理ステップの前）のマーブルの速さ。最初のゴールでファンファーレ（ド・ミ・ソ・ド）、2 位以降は短いチャイム
- 鳴らしすぎ防止: マーブルごとに 80ms 以上あける、全体で毎秒 12 回まで
- 音が重なって割れるのを防ぐ（最終レビューの修正）: 出力は 音ごとのゲイン → マスターゲイン 0.5 → コンプレッサ → 出力。コツン音は開始が 15ms 以内に重なるものを 3 個までにし、開始を 0〜8ms ずらす。チャイムはファンファーレが鳴っている間と、前のチャイムから 120ms 以内は鳴らさない（同時にゴールしたときはファンファーレだけが聞こえる）
- iOS の制約のため「はしらせる」と「もういっかい」のタップで AudioContext を解除する
- 動画の音（改訂2。REQ-RAC-13）: `recordingStream()` が、コンプレッサの出力を `MediaStreamAudioDestinationNode` にもつないだ音の流れを返す（初回に作り、以後は同じもの）。解除前・作れない環境では null（動画は音なしで記録する）

### DES-17 保存

- 要件: REQ-CRS-04, REQ-TEC-02, REQ-TEC-03, REQ-TEC-08, REQ-TEC-09
- モジュール: `src/storage/repository.ts`, `src/storage/autosave.ts`

- 保存は `CourseRepository` インターフェース経由のみ（将来、アカウント同期版の実装に差し替えられる。REQ-TEC-03）
- 実装は IndexedDB（`idb-keyval`）。キー `course:<id>` にコース、`thumb-square:<id>` にサムネイル（240 × 240 の JPEG。形を変えるたびに、前の形と区別するためキーを変えた: 横長の `thumb:<id>` → 改訂7の縦長 `thumb-tall:<id>` → 改訂8の正方形。前のキーは読まず、そのコースの新しいサムネイルを書くとき・コースを消すときに消す）。`putThumbnail(id, thumbnail)` はサムネイルだけを書く（一覧での作り直しが、コース本体を古い版で上書きしないため）
- `list()` は更新日時の新しい順。`parseCourse` に失敗したデータは一覧から外す（壊れたデータでアプリが止まらない）
- 自動保存: 変更から 500ms 後にまとめて保存し、サムネイルも作り直す。画面が隠れたとき（`visibilitychange`）は即座に保存する
- 起動時に `navigator.storage.persist()` を要求する
- 書き出し・読み込みは作らない（REQ-TEC-09）

### DES-18 PWA・オフライン

- 要件: REQ-TEC-02, REQ-TEC-04, REQ-ENV-02, REQ-ENV-03, REQ-APP-05
- モジュール: `src/app/pwa.ts`, `vite.config.ts`, `index.html`, `public/icon.svg`

- `vite-plugin-pwa`（generateSW、自動更新）で全ファイル（Rapier の WASM を含む JS）を事前キャッシュし、オフラインで起動できる
- マニフェスト: name・short_name「まーぶるらん」、display standalone、display_override fullscreen → standalone（改訂4。Android の Chrome のホーム画面版は時計の列と操作バーも消した全画面で開く。iPhone は display_override を読まず standalone のまま。REQ-APP-05）、orientation portrait（改訂7。改訂1では landscape。Android のホーム画面版が読む。iPhone は読まない）、アイコン 192/512（maskable を含む）と apple-touch-icon 180。アイコンは `public/icon.svg` から `@vite-pwa/assets-generator` で作る。英語の端末のために `manifest.en.webmanifest` も出す（name・short_name・lang のほかは同じ。小さな Vite プラグインが出し、precache に入る。改訂6、DES-23）
- iOS 用の meta（apple-mobile-web-app-capable など）、`viewport-fit=cover`
- iPhone（WebKit）と Android（Chromium）の両方を E2E のエミュレーションで確認する（REQ-ENV-03）

### DES-19 配信

- 要件: REQ-TEC-05
- モジュール: `.github/workflows/deploy.yml`

- main への push で GitHub Actions が check → build → GitHub Pages へ配信。Vite の `base` は `/marblerun-factory/`。URL は `https://<アカウント>.github.io/marblerun-factory/` で固定
- GitHub の無料プランで Pages を使うにはリポジトリを公開にする必要がある。リポジトリ作成と公開範囲は実行時に依頼者へ確認する

### DES-20 トレーサビリティ

- 要件: （全要件の対応を検証する仕組み）
- モジュール: `scripts/trace-lib.mjs`, `scripts/trace.mjs`, `docs/superpowers/manual-checks.md`

- 要件 ID は仕様書で `[REQ-xxx-nn]` `[AG-nn]` と書いて定義する
- 設計: この文書の各 `### DES-nn` 見出しの「要件:」「モジュール:」行
- 計画: 各タスクの `**Traces:**` 行
- 自動テスト: テスト名に `[REQ-xxx-nn]` を含める（`tests/**/*.test.ts`, `e2e/**/*.spec.ts`）。ただし `tests/trace/` はチェッカー自身のテスト（ID を含む見本データ）なので検証の数に入れない。要件のテストをここに置かないこと
- 手動確認: `manual-checks.md` の `- [ ] [MC-nn] (ID, ...)` 行
- `npm run trace` は対応表 `docs/superpowers/traceability.md` を作り、抜けを表示する。`--strict` では、要件ごとに 設計・タスク・検証（テストか手動確認）のどれかが欠けている、または「モジュール:」のファイルが存在しないときに失敗する。最後のタスクで CI の check に `--strict` を加える

### DES-21 動画記録

- 要件: REQ-RAC-12, REQ-RAC-13, REQ-RAC-14
- モジュール: `src/race/countdown.ts`, `src/render/videoFrame.ts`, `src/race/recorder.ts`, `src/app/saveVideo.ts`, `src/storage/prefs.ts`

- カウントダウン（REQ-RAC-12）: `countdownFrame(経過秒)` が 3, 2, 1 の数字と拡大率・透明度を返す。数字ごとに 1 秒。最初の 0.15 秒で拡大率 0.3 → 1.25 へ素早く大きくなり（透明度 1）、残りで 1.25 → 0.8 へ縮みながら透明度 1 → 0 へ消える。3 秒で終わり（null）
- 動画の絵（REQ-RAC-13）: 記録用の canvas（高さ 720px、横は画面の縦横比、偶数。縦向きなら縦長）に毎フレーム、レースの canvas を縮小して写し、上辺にゴールした順の色の丸（丸と結果の大きさは、動画の高さと「幅の 1.7 倍」の小さいほうに対する割合。縦長の動画で丸の列・結果の板が横にはみ出さないため。改訂7）、結果を出した後は暗い幕と結果（「けっか」と順位の色の列）を描く。カウントダウンはレースの canvas に描かれているので、そのまま映る。横向きの間と、レースの canvas が横長の間（縦に戻った直後で canvas の大きさがまだ直っていないとき）は、新しい絵を写さない（動画は前の絵のまま続く）。縦長で縦横比が動画と 5% を超えて違うとき（Android のブラウザで全画面を抜けた・入ったとき、窓の大きさを変えたとき）は、伸ばさずに動画の中に収めて、余白を黒く塗る（改訂4）
- 記録（REQ-RAC-13）: 記録用 canvas の `captureStream(30)` に音（DES-16 の `recordingStream()`）を足し、`MediaRecorder`（mp4 を優先、なければ webm。4 Mbps、1 秒ごとにデータを受け取る）で記録する。`stopAfter(秒)` は止めていない間のフレームの時間で数えて止める。`pause()` の間は絵も描かない。`discard()` は止めて捨てる。記録が終わったら、記録用 canvas の track を止めて、canvas を 0 × 0 にして手放す（iOS は大きな canvas のメモリをすぐには返さない）。記録用の `MediaRecorder` の error は、console.warn で知らせて記録を捨てる。記録した時間（`stopAfter` と同じく、止めていない間のフレームの時間）が `VIDEO.maxSeconds`（600 秒）に達したら、`stopAfter` を待たずにそこで止める（動画はそこまでで、結果画面から保存できる）
- 記録できるか（`canRecord()`）: `MediaRecorder` と `HTMLCanvasElement.prototype.captureStream` があり、候補の形式のどれかが使えること
- 保存（REQ-RAC-14）: 指で触る端末（`(pointer: coarse)`）でファイルの共有ができれば共有の画面を開く（iPhone は「ビデオを保存」で写真へ）。キャンセルなら何もしない（共有の画面がすでに開いていて `InvalidStateError` で断られたときも同じ）。それ以外の失敗や、PC（マウス）ではダウンロード（`<a download>`）。ファイル名は `marblerun-YYYYMMDD-HHMMSS.mp4`（または .webm）
- 設定（REQ-RAC-12）: 「どうが」の ON/OFF を `localStorage` に覚える。読めない・書けない環境では OFF

### DES-22 アプリとして使う（改訂4）

- 要件: REQ-APP-01, REQ-APP-02, REQ-APP-03, REQ-APP-04, REQ-APP-05, REQ-APP-06
- モジュール: `src/app/appEnv.ts`, `src/app/appInstalled.ts`, `src/app/installGuide.ts`, `src/app/guideCopy.ts`, `src/app/fullscreen.ts`, `src/app/backGuard.ts`

- どこで開かれたか（`appEnv.ts`）: 起動のときに 1 回だけ、platform（UA に iPhone・iPad・iPod、または Macintosh で指で触れる → ios。Android → android。ほか → other）、phone（`(pointer: coarse)`）、installed（`navigator.standalone`、`(display-mode: standalone)`、`(display-mode: fullscreen)` のどれか）を決める。ブラウザで全画面にしても `display-mode: fullscreen` になるので、判定し直さない。案内と全画面を動かすかは、この判定だけで決める。将来ストアアプリで包んだら、ここで installed とすれば止まる（REQ-TEC-03）
- 案内（REQ-APP-01〜04。`installGuide.ts`）: phone で installed でないとき（スマホのブラウザ）、開くたびに最初に出す（覚えておかない）。開き直すボタンは置かない（改訂9で一覧の「ホーム画面に追加」を外した）。文字は `GUIDE_COPY`（おうちの方向け、漢字あり）。Android は、Chrome のメニューから追加する手順の文。追加のボタンは置かない（Chrome がページから確認を出せるのは、1 回以上タップして 30 秒以上見たあとだけなので。改訂9）。`beforeinstallprompt` は受け取らない（Chrome 自身の追加の表示はそのまま出る）。`appInstalled.ts` が `appinstalled` を見張り、入れ終わったら「ホーム画面の「まーぶるらん」から開いてください」に替える。iPhone は見出しを「遊ぶ前に、ホーム画面に追加してください」に替え、手順 4 つ（共有ボタンの絵つき。最後はアイコンから開く）と、太字の「ためしに作ったコースは、引き継がれません。」を出す（保存場所が別。REQ-TEC-09）。閉じるボタンは「ためしに あそぶ」（改訂5）。ほかはメニューの手順。Android とほかは「このまま あそぶ」で閉じる。案内の箱は、横向きの Safari の短い画面では箱の中だけ縦にスクロールする。重なりは「スマホを よこむきに してね」より下
- 全画面（REQ-APP-05。`fullscreen.ts`）: Android のホーム画面版は、マニフェストの display_override で初めから全画面（DES-18）。Android のブラウザでは、案内の「このまま あそぶ」のタップの中で `requestFullscreen({ navigationUI: 'hide' })` を求め、なれたら `screen.orientation.lock('portrait')`（改訂7。改訂4〜6 は landscape）。全画面から抜けたら（戻るのジェスチャーで抜けることが多い）、次の `pointerup` で 1 回求め直す。断られたら、次に触れたときにもう一度。対応しないブラウザでは何も起きない（知らせない）。iPhone のブラウザは動画のほかは全画面にできないので、案内で代える
- 戻る操作（REQ-APP-06。`backGuard.ts`）: どの画面でも、今の画面の上に印の履歴（`history.state` が `{ marblerunGuard: true }`）を 1 つ積んでおく。戻るで印が消えたら（`popstate`）、URL を今の画面に書き戻して画面は変えない。印は次の `pointerup` で積み直す（Chrome は、指の操作なしで積んだ履歴を戻るで飛ばすため。触れずに 2 回続けて戻ると、2 回目は受け止められない）。ハッシュの書き換えでも `popstate` が来るが、履歴が 1 つ増えているので戻るとは見分けられる（その画面はルーターの `hashchange` が出す）。Android のホーム画面版も戻るでは閉じない（ホームへのジェスチャーで閉じる）。再読み込み（自動更新、端末が戻したタブ）で印の履歴の上で開いたときは、印を消して次に触れたときに積み直す（下の履歴は前のページのもので、戻るとページを読み直すため）

### DES-23 言語（改訂6）

- 要件: REQ-LNG-01, REQ-LNG-02, REQ-LNG-03, REQ-LNG-04, REQ-ENV-01
- モジュール: `src/app/lang.ts`, `src/app/copy.ts`, `src/app/guideCopy.ts`, `src/app/main.ts`, `vite.config.ts`

- 言語の選び方（REQ-LNG-01。`lang.ts` の `detectLang`）: アドレスの `?lang=en`・`?lang=ja` があればそれ。なければ `navigator.languages` の先頭を小文字にして、`ja` で始まれば日本語、それ以外は英語。空なら日本語。起動のとき、何かを待つ前に 1 回だけ決める（`main.ts`）
- 文言の表（REQ-LNG-02・03）: `copy.ts` に `COPY_JA`（今までの `COPY` の値。`rotate` だけ「スマホを たてむきに してね」）と `COPY_EN`、`guideCopy.ts` に `GUIDE_COPY_JA` と `GUIDE_COPY_EN`。キーは型で同じに揃える（足りないと `tsc` が落ちる）。`COPY`・`GUIDE_COPY` は今の言語の値が入った 1 つのオブジェクトで、`setLanguage` が中身を入れ替える。読み込んだ直後は日本語（既存のテストは日本語のまま動く）。画面は使うたびに（関数の中で）読む。モジュールの最上位で読むと、日本語のまま固まる
- 言語に合わせるもの（REQ-LNG-04。`setLanguage`）: `<html lang>`、`document.title`、`apple-mobile-web-app-title`（iPhone がホーム画面の名前に使う）、`<link rel="manifest">`（英語のときは `manifest.en.webmanifest`）。アプリ名は英語で「Marble Run」
- 英語のマニフェスト（`vite.config.ts`）: マニフェストの中身を 1 つの定数にし、日本語は VitePWA にそのまま渡す。英語は name・short_name・lang だけ替えて、小さなプラグインが `manifest.en.webmanifest` として出す（precache に入る）。Chrome は link の href が変わると取り直すが、追加の名前が本当に変わるかは実機で確かめる（MC-22・MC-23）
- 変えないもの: コース・保存データ・動画のファイル名（`marblerun-…`）。言語を変えても同じコースが出る。物理・描画の数字（カウントダウンなど）
- 英語の言葉: 子ども向けの短い単語。長さは日本語より長くなりやすいので、画面ごとに確かめ、はみ出しは CSS で直す（言葉を変えるときは依頼者に見せる）
