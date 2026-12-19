# マーブルラン・ファクトリー Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 6歳の子がスマホで2Dマーブルランのコースを作り、8個のマーブルの物理レースを見て楽しめる、オフライン対応の Web アプリを作る。

**Architecture:** TypeScript + Vite のフレームワークなし SPA。Rapier 2D（WASM）で物理、Canvas 2D で描画、IndexedDB で保存、vite-plugin-pwa でオフライン化し、GitHub Pages で配信する。物理・レース・編集ロジックは DOM に依存しない純粋なモジュールにして Vitest で検証し、画面は Playwright（iPhone 14 Pro / Pixel 7 エミュレーション）で検証する。

**Tech Stack:** TypeScript (strict), Vite, `@dimforge/rapier2d-compat`, `idb-keyval`, Vitest, jsdom, fake-indexeddb, Playwright, vite-plugin-pwa, `@vite-pwa/assets-generator`, GitHub Actions

**Spec:** `docs/superpowers/specs/2026-12-12-marblerun-factory-design.md`（要件 ID の定義元）
**Technical design:** `docs/superpowers/design/2026-12-12-marblerun-factory-technical-design.md`（DES-01〜20。各タスクの実装はここに従う）
**改訂1（2026-12-12）:** 横向き・広いコース・スピード感。仕様書 10章。Task 8b を追加し、Task 9 以降を改訂済み
**改訂2（2026-12-13）:** 大砲の取り込み（筒全体）とため、大砲の玉の通り道、レースの動画記録。仕様書 10章 改訂2。Task 21・21b・22・23 を末尾に追加（この順に実行）
**改訂3（2026-12-13）:** どうがの とる/とらない、レース画角 2 倍、保存ボタンの じゅんびちゅう（計画タスクなし、直接実装）
**改訂4（2026-12-15）:** ホーム画面への追加の案内・全画面・戻る対策。仕様書 8.7 と 10章 改訂4。Task 24・25・26 を末尾に追加（この順に実行。作業はブランチ `revision-4` で行い、最後に main へマージする）
**改訂6（2026-12-15）:** 英語版・言語の自動切り替え・縦向きの文言。仕様書 8.8 と 10章 改訂6。Task 27・28・29 を末尾に追加（この順に実行。作業はブランチ `revision-6` で行い、配信の前に依頼者が英語の文言を確認する）
**Manual checks:** `docs/superpowers/manual-checks.md`

## トレーサビリティの規則（全タスク共通）

- 各タスクの `**Traces:**` 行は、そのタスクが実装する DES と、そのタスクのテストが検証する要件 ID を列挙する。`scripts/trace.mjs` がこの行を読む。書式を変えない
- テスト名には検証する要件 ID を角括弧で入れる（例: `it('[REQ-PHY-03] marbles pass through each other', ...)`）。1つのテストに複数可
- 各タスクの最後に `npm run trace` を実行し、そのタスクの要件が「設計・タスク・検証」でつながったことを `docs/superpowers/traceability.md` で確認してからコミットする
- Task 20 で `--strict` を CI に入れ、抜けがあれば失敗させる

## Global Constraints

- Node 20 以上。パッケージは上の Tech Stack 以外を追加しない
- TypeScript `strict: true`。`src/` に `.js` を置かない
- 世界座標: 単位 u、原点は世界の左上、y 下向き、角度はラジアンで時計回りが正。世界は 160u × 180u、画面1枚 = 横 16u × 縦 9u（横向き。改訂1）。テストは補助の小さな世界（幅 9u）を使ってよい
- 物理の初期化は `initPhysics()`（Task 4）を1回 await してから。テストは `beforeAll(initPhysics)`
- Vite の `base` は `/marblerun-factory/`
- 画面の文字はすべて `src/app/copy.ts` の `COPY` から取る。ひらがな・長音「ー」・空白・句読点のみ。スタートは 🚩、ゴールは 🏁 のアイコンだけ
- `COPY` の値（そのまま使う）: appName「まーぶるらん」, newCourse「あたらしく つくる」, deleteConfirm「けしても いい？」, delete「けす」, cancel「やめる」, back「もどる」, undo「もどす」, run「はしらせる」, tabFixed「うごかない」, tabFree「うごく」, tabForce「ちから」, rect「しかく」, circle「まる」, triangle「さんかく」, nail「くぎ」, spring「ばね」, cannon「たいほう」, fan「せんぷうき」, end「おわり」, result「けっか」, again「もういっかい」, edit「なおす」, rotate「よこに してね」
- 定数はすべて `src/config.ts`（値は Task 2 のコードブロックのとおり。Task 8b で変えた値はそちらが優先）。他のファイルに数値を直書きしない
- 保存は `CourseRepository` 経由のみ
- コミットは Conventional Commits。本文の最後に `Co-Authored-By: Claude <モデル名> <noreply@anthropic.com>`（コミットを書いたモデル）

## Review Focus

- 部品を大量に置く（150 個）: ゴーストの再計算が 200ms 以内に終わり、操作が固まらない → Task 7 に性能テスト
- 編集の途中でアプリが隠れる（ホームへ戻る、電話）: 直前の編集が失われない → Task 12 の flush テストと Task 15 の E2E
- 画面復帰直後の巨大なフレーム間隔: マーブルがワープせず、処理落ちが連鎖しない → Task 16 の `stepsForFrame` テスト
- 部品をコースの左右・上下の外へドラッグして離す: コース内に収まる → Task 8 のテスト
- 壊れた・古い形式の保存データ: 一覧から外れるだけでアプリは起動する → Task 12 のテスト
- 部品が広い世界に散らばる（左右に 100u 以上）: 画面内の部品だけを描き、カクつかない → Task 10 の `isOnScreen` テスト（改訂1）

## ファイル構成

```
index.html, vite.config.ts, tsconfig.json, package.json, playwright.config.ts, pwa-assets.config.ts
public/icon.svg
scripts/trace-lib.mjs, scripts/trace.mjs                    DES-20
src/config.ts                                               DES-02
src/model/types.ts, src/model/course.ts                     DES-03
src/model/geometry.ts, src/physics/colliders.ts             DES-04
src/physics/rapier.ts, src/physics/world.ts, src/physics/colliderDesc.ts   DES-05
src/physics/forces.ts                                       DES-06
src/sim/rng.ts, src/sim/raceSim.ts                          DES-07
src/sim/ghosts.ts                                           DES-08
src/physics/query.ts, src/editor/placement.ts               DES-09
src/editor/store.ts                                         DES-10
src/editor/gestures.ts, src/render/handles.ts, src/editor/controller.ts   DES-11
src/app/copy.ts, listScreen.ts, editorScreen.ts, raceScreen.ts, resultOverlay.ts, style.css   DES-12
src/race/camera.ts                                          DES-13
src/race/loop.ts                                            DES-14
src/render/view.ts, src/render/textures.ts, src/render/renderer.ts        DES-15
src/audio/sound.ts                                          DES-16
src/storage/repository.ts, src/storage/autosave.ts          DES-17
src/app/pwa.ts                                              DES-18
src/app/main.ts, src/app/router.ts, src/app/debug.ts        DES-01
.github/workflows/deploy.yml                                DES-19
tests/**  (Vitest, src と同じ構成)   e2e/**  (Playwright)
```

---

### Task 1: プロジェクトの土台とトレーサビリティ検証

**Traces:** DES-01, DES-20, REQ-TEC-01, REQ-TEC-06

**Files:**
- Create: `.gitignore`, `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/app/main.ts`（空のエントリ）, `scripts/trace-lib.mjs`, `scripts/trace.mjs`
- Test: `tests/trace/trace-lib.test.ts`

**Interfaces:**
- Produces（`scripts/trace-lib.mjs`、すべて純粋関数）:
  - `extractRequirements(specText: string): Map<string, string>` — `[REQ-xxx-nn]` と `[AG-nn]` の最初の出現を定義とし、ID → 後続の本文（`**` を除く）
  - `extractDesign(text: string): { id: string; title: string; reqs: string[]; modules: string[] }[]`
  - `extractTasks(text: string): { n: number; title: string; traces: string[] }[]`
  - `extractTestRefs(files: { path: string; text: string }[]): Map<string, string[]>`
  - `extractManualChecks(text: string): { id: string; reqs: string[]; done: boolean }[]`
  - `buildMatrix(input: { requirements: Map<string,string>; design: ...; tasks: ...; testRefs: Map<string,string[]>; manualChecks: ...; fileExists: (p: string) => boolean }): { rows: { id: string; text: string; des: string[]; tasks: number[]; tests: string[]; manual: string[] }[]; gaps: ({ id: string; missing: 'design' | 'task' | 'verification' } | { id: string; missing: 'module'; path: string })[] }`
  - `renderMarkdown(matrix): string`
- Produces（npm scripts）: `dev`, `build`（`tsc --noEmit && vite build`）, `build:e2e`（`vite build --mode e2e`）, `preview`, `test`（`vitest run`）, `e2e`（`playwright test`）, `trace`（`node scripts/trace.mjs`）, `check`（`tsc --noEmit && vitest run && node scripts/trace.mjs`）

- [ ] **Step 1: リポジトリを初期化する**

`git init`。`.gitignore` に `node_modules/ dist/ .superpowers/ .playwright-mcp/ test-results/ playwright-report/` を書く。

- [ ] **Step 2: パッケージとビルド設定を入れる**

`npm init -y` → 依存を入れる（runtime: `@dimforge/rapier2d-compat idb-keyval`、dev: `typescript vite vitest jsdom fake-indexeddb @playwright/test vite-plugin-pwa @vite-pwa/assets-generator`）。`"type": "module"`。上記 scripts を設定。`tsconfig.json`: `strict`, `target ES2022`, `module ESNext`, `moduleResolution bundler`, `lib ["ES2022","DOM","DOM.Iterable"]`, `include ["src","tests","e2e"]`。`vite.config.ts`: `base: '/marblerun-factory/'`、`test: { include: ['tests/**/*.test.ts'] }`。`index.html` は `<div id="app">` と `src/app/main.ts` の読み込みだけ。

- [ ] **Step 3: 失敗するテストを書く**

```ts
// tests/trace/trace-lib.test.ts
import { describe, it, expect } from 'vitest';
import { extractRequirements, extractDesign, extractTasks, extractTestRefs, extractManualChecks, buildMatrix, renderMarkdown } from '../../scripts/trace-lib.mjs';

describe('trace-lib', () => {
  it('extracts REQ and AG definitions only', () => {
    const r = extractRequirements('- **[REQ-PHY-03]** マーブル同士は衝突しない\n- **[AG-02]** 食い違う\n- **[GOAL-01]** x\n- 参照（→ REQ-PHY-03）');
    expect([...r.keys()]).toEqual(['REQ-PHY-03', 'AG-02']);
    expect(r.get('REQ-PHY-03')).toBe('マーブル同士は衝突しない');
  });
  it('reads 要件 and モジュール lines under DES headings', () => {
    const d = '### DES-05 物理ワールド\n\n- 要件: REQ-PHY-03, AG-03\n- モジュール: `src/physics/world.ts`, `src/physics/rapier.ts`\n\n### DES-20 トレーサビリティ\n\n- 要件: （全要件）\n- モジュール: `scripts/trace.mjs`';
    expect(extractDesign(d)).toEqual([
      { id: 'DES-05', title: '物理ワールド', reqs: ['REQ-PHY-03', 'AG-03'], modules: ['src/physics/world.ts', 'src/physics/rapier.ts'] },
      { id: 'DES-20', title: 'トレーサビリティ', reqs: [], modules: ['scripts/trace.mjs'] },
    ]);
  });
  it('reads the Traces line of each task', () => {
    expect(extractTasks('### Task 4: 物理ワールド\n\n**Traces:** DES-05, REQ-PHY-03, AG-03\n'))
      .toEqual([{ n: 4, title: '物理ワールド', traces: ['DES-05', 'REQ-PHY-03', 'AG-03'] }]);
  });
  it('maps ids found in test files to the files', () => {
    const m = extractTestRefs([
      { path: 'tests/a.test.ts', text: "it('[REQ-PHY-03] pass', () => {})" },
      { path: 'e2e/b.spec.ts', text: "test('[REQ-PHY-03][AG-03] x', async () => {})" },
    ]);
    expect(m.get('REQ-PHY-03')).toEqual(['tests/a.test.ts', 'e2e/b.spec.ts']);
    expect(m.get('AG-03')).toEqual(['e2e/b.spec.ts']);
  });
  it('reads manual checks with their ids and state', () => {
    expect(extractManualChecks('- [ ] [MC-04] (REQ-RAC-10) 音\n- [x] [MC-05] (REQ-TEC-05, AG-01) url'))
      .toEqual([{ id: 'MC-04', reqs: ['REQ-RAC-10'], done: false }, { id: 'MC-05', reqs: ['REQ-TEC-05', 'AG-01'], done: true }]);
  });
  it('reports missing design, task, verification and module files', () => {
    const m = buildMatrix({
      requirements: new Map([['REQ-PHY-01', 'a'], ['REQ-PHY-02', 'b']]),
      design: [{ id: 'DES-05', title: 't', reqs: ['REQ-PHY-01', 'REQ-PHY-02'], modules: ['src/x.ts'] }],
      tasks: [{ n: 4, title: 't', traces: ['DES-05', 'REQ-PHY-01'] }],
      testRefs: new Map([['REQ-PHY-01', ['tests/x.test.ts']]]),
      manualChecks: [],
      fileExists: () => false,
    });
    expect(m.gaps).toEqual([
      { id: 'REQ-PHY-02', missing: 'task' },
      { id: 'REQ-PHY-02', missing: 'verification' },
      { id: 'DES-05', missing: 'module', path: 'src/x.ts' },
    ]);
    expect(m.rows[0]).toEqual({ id: 'REQ-PHY-01', text: 'a', des: ['DES-05'], tasks: [4], tests: ['tests/x.test.ts'], manual: [] });
    expect(renderMarkdown(m)).toContain('| REQ-PHY-01 |');
  });
});
```

- [ ] **Step 4: 失敗を確認する**

Run: `npx vitest run tests/trace/trace-lib.test.ts`
Expected: FAIL（`scripts/trace-lib.mjs` が存在しない）

- [ ] **Step 5: `scripts/trace-lib.mjs` を実装する**

ID の正規表現は `/\[((?:REQ-[A-Z]{3}|AG)-\d{2})\]/g`（定義・テスト用）と、設計・計画・手動確認の行の中では角括弧なしの `/\b((?:REQ-[A-Z]{3}|AG|DES)-\d{2})\b/g`。gaps の順は「要件ごとに design → task → verification」の後に module。`renderMarkdown` は表（ID | 要件 | 設計 | タスク | 自動テスト | 手動確認）と「抜け」節を出す。

- [ ] **Step 6: テストが通ることを確認する**

Run: `npx vitest run tests/trace/trace-lib.test.ts`
Expected: PASS（6 tests）

- [ ] **Step 7: `scripts/trace.mjs`（CLI）を実装して動かす**

仕様書・技術設計書・計画・`manual-checks.md` と、`tests/**/*.test.ts`・`e2e/**/*.spec.ts`（`fs.readdirSync(dir, { recursive: true })`）を読み、`docs/superpowers/traceability.md` を書き出し、`requirements: N, gaps: M` を表示する。`--strict` のときだけ gaps > 0 で exit 1。

Run: `npm run trace`
Expected: exit 0、`docs/superpowers/traceability.md` が生成され、まだテストがないので多数の verification gap が表示される

- [ ] **Step 8: コミットする**

```bash
git add -A
git commit -m "chore: scaffold project and add traceability checker"
```

---

### Task 2: 定数とコースモデル

**Traces:** DES-02, DES-03, REQ-CRS-02, REQ-PRT-01, REQ-PRT-09, REQ-PRT-10, REQ-PRT-11, REQ-TEC-08, REQ-RAC-01

（改訂1: 世界の広さ・新規コースのスタートとゴールの位置・`extendCourse` は Task 8b で変更する。下は改訂前の記録）

**Files:**
- Create: `src/config.ts`, `src/model/types.ts`, `src/model/course.ts`, `tests/helpers/courses.ts`
- Test: `tests/model/course.test.ts`

**Interfaces:**
- Produces（`types.ts`）: 技術設計書 DES-03 の `Vec2`, `Pose`, `ShapeKind`, `Mobility`, `ForceKind`, `ShapePart`, `ForcePart`, `MarkerPart`, `Part`, `Course` をそのまま。加えて `type PartTemplate = { kind: 'shape'; shape: ShapeKind; mobility: Mobility } | { kind: ForceKind }`
- Produces（`course.ts`）:
  - `createCourse(seq: number, opts?: { id?: string; now?: number }): Course`
  - `createPart(template: PartTemplate, at: Vec2, id?: string): Part`（大きさは `DEFAULT_SIZES`、角度 0、free の nails は `[]`、id 省略時 `crypto.randomUUID()`）
  - `extendCourse(course: Course, now?: number): Course | null`（上限なら null）
  - `clampSize(v: number): number`
  - `isFree(part: Part): boolean`
  - `findPart(course: Course, id: string): Part | undefined`
  - `class CourseParseError extends Error`、`parseCourse(data: unknown): Course`
- Produces（`tests/helpers/courses.ts`、テスト専用）:
  - `course(parts: Part[], opts?: { height?: number; start?: Vec2 | null; goal?: Vec2 | null; goalSize?: { w: number; h: number } }): Course`（既定 height 36、start (4.5,2)、goal (4.5,height−2) で大きさは `DEFAULT_SIZES`。null で省略）
  - `fixed(shape: ShapeKind, x: number, y: number, w: number, h: number, angle?: number, id?: string): ShapePart`
  - `free(shape: ShapeKind, x: number, y: number, w: number, h: number, angle?: number, nails?: Vec2[], id?: string): ShapePart`
  - `force(kind: ForceKind, x: number, y: number, angle?: number, id?: string): ForcePart`
  - `floor(y: number, id?: string): ShapePart`（= `fixed('rect', 4.5, y, 9, 0.2, 0, id)`）
  - `domino(x: number, floorY: number, angle?: number, id?: string): ShapePart`（0.15×1.2、底が床の上面 `floorY−0.1` に接する位置）

- [ ] **Step 1: `src/config.ts` を書く**（値は以下で確定。調整するときはこのファイルだけ変える）

```ts
export const COURSE_WIDTH = 9;
export const SCREEN_HEIGHT = 18;
export const INITIAL_SCREENS = 5;
export const MAX_SCREENS = 20;
export const GRAVITY = 25;
export const FIXED_DT = 1 / 120;
export const MAX_STEPS_PER_FRAME = 8;
export const MAX_FRAME_DT = 0.25;
export const MARBLE_COUNT = 8;
export const MARBLE_RADIUS = 0.22;
export const MARBLE_COLORS = ['#e53935', '#1e88e5', '#fdd835', '#43a047', '#8e24aa', '#fb8c00', '#ec407a', '#00acc1'] as const;
export const MARBLE_DENSITY = 3;
export const PART_DENSITY = 1;
export const FRICTION = 0.4;
export const RESTITUTION = 0.3;
export const SPAWN_SPACING = 0.6;
export const SPAWN_JITTER = 0.01;
export const STUCK_SPEED = 0.05;
export const STUCK_SECONDS = 10;
export const MARBLE_OUT_MARGIN = 2;
export const PART_OUT_MARGIN = 5;
export const WALL_TOP = -20;
export const SPRING_SPEED = 16;
export const SPRING_SENSOR = 0.15;
export const SPRING_COOLDOWN = 0.2;
export const CANNON_SPEED = 18;
export const CANNON_COOLDOWN = 0.25;
export const CANNON_MAX_RADIUS = 0.6;
export const CANNON_EXIT_GAP = 0.3;
export const FAN_RANGE = 4;
export const FAN_ACCEL = 30;
export const PART_MIN_SIZE = 0.2;
export const PART_MAX_SIZE = 9;
export const SNAP_ANGLE = (5 * Math.PI) / 180;
export const SNAP_DISTANCE = 0.3;
export const SNAP_GAP = 0.002;
export const SNAP_LIFT_STEP = 0.02;
export const GHOST_SECONDS = 2;
export const GHOST_POS_EPS = 0.05;
export const GHOST_ANGLE_EPS = (3 * Math.PI) / 180;
export const UNDO_LIMIT = 50;
export const AUTOSAVE_DELAY_MS = 500;
export const CAMERA_PADDING = 1.5;
export const RACE_ZOOM = [0.5, 1.0] as const;
export const EDITOR_ZOOM = [0.5, 2.0] as const;
export const GOAL_HOLD_SECONDS = 2;
export const MANUAL_CAMERA_TIMEOUT = 3;
export const CAMERA_SMOOTHING = 4;
export const RESULT_DELAY_SECONDS = 1.5;
export const DRAG_THRESHOLD_PX = 6;
export const HANDLE_HIT_PX = 28;
export const PART_HIT_TOLERANCE_PX = 10;
export const ROTATE_HANDLE_OFFSET_PX = 36;
export const HIT_MIN_INTERVAL_MS = 80;
export const HIT_MAX_PER_SECOND = 12;
export const START_POS = { x: 4.5, y: 2 };
export const GOAL_INSET = 2;
export const DEFAULT_SIZES = {
  rect: { w: 2, h: 0.25 }, circle: { w: 0.6, h: 0.6 }, triangle: { w: 1, h: 0.8 },
  spring: { w: 0.8, h: 0.5 }, cannon: { w: 1.2, h: 0.5 }, fan: { w: 0.6, h: 1 },
  start: { w: 4.8, h: 0.8 }, goal: { w: 3, h: 0.6 },
} as const;
```

- [ ] **Step 2: 失敗するテストを書く**

```ts
// tests/model/course.test.ts
it('[REQ-CRS-02] a new course is 9u wide and 5 screens tall', () => {
  const c = createCourse(1); expect(c.width).toBe(9); expect(c.height).toBe(90); expect(c.schemaVersion).toBe(1);
});
it('[REQ-PRT-09][REQ-PRT-10] a new course has one start near the top and one goal near the bottom', () => {
  const c = createCourse(1);
  const starts = c.parts.filter(p => p.kind === 'start'); const goals = c.parts.filter(p => p.kind === 'goal');
  expect(starts).toHaveLength(1); expect(starts[0]).toMatchObject({ x: 4.5, y: 2 });
  expect(goals).toHaveLength(1); expect(goals[0]).toMatchObject({ x: 4.5, y: 88 });
});
it('[REQ-CRS-02] extendCourse adds one screen until 20 screens', () => {
  let c: Course | null = createCourse(1);
  expect(extendCourse(c)!.height).toBe(108);
  for (let i = 5; i < 20; i++) c = extendCourse(c!);
  expect(c!.height).toBe(360); expect(extendCourse(c!)).toBeNull();
});
it('[REQ-PRT-11] sizes are clamped to 0.2..9', () => {
  expect(clampSize(0.05)).toBe(0.2); expect(clampSize(12)).toBe(9); expect(clampSize(1.5)).toBe(1.5);
});
it('[REQ-PRT-01] createPart takes mobility from the template and free parts start without nails', () => {
  const p = createPart({ kind: 'shape', shape: 'rect', mobility: 'free' }, { x: 1, y: 2 });
  expect(p).toMatchObject({ kind: 'shape', mobility: 'free', nails: [], x: 1, y: 2, w: 2, h: 0.25, angle: 0 });
  expect(isFree(p)).toBe(true);
  expect(isFree(createPart({ kind: 'spring' }, { x: 1, y: 2 }))).toBe(false);
});
it('[REQ-TEC-08] parseCourse round-trips JSON and rejects other schema versions', () => {
  const c = createCourse(3);
  expect(parseCourse(JSON.parse(JSON.stringify(c)))).toEqual(c);
  expect(() => parseCourse({ ...c, schemaVersion: 2 })).toThrow(CourseParseError);
  expect(() => parseCourse({})).toThrow(CourseParseError);
  expect(() => parseCourse({ ...c, parts: [{ kind: 'shape', shape: 'hexagon' }] })).toThrow(CourseParseError);
});
it('[REQ-RAC-01] there are eight distinct marble colors', () => {
  expect(new Set(MARBLE_COLORS).size).toBe(MARBLE_COUNT);
});
```

- [ ] **Step 3: 失敗を確認する** — Run: `npx vitest run tests/model/course.test.ts` / Expected: FAIL（モジュールなし）

- [ ] **Step 4: `types.ts`, `course.ts`, `tests/helpers/courses.ts` を実装する**

`parseCourse` は全フィールドの型、`kind`・`shape`・`mobility` の列挙値、数値の有限性を確かめる。更新系は新しいオブジェクトを返す（`updatedAt` を `now ?? Date.now()` に）。

- [ ] **Step 5: テストが通ることを確認する** — Run: `npx vitest run tests/model/course.test.ts` / Expected: PASS

- [ ] **Step 6: `npm run trace` で Task 2 の要件に verification が付いたことを確認し、コミットする**

```bash
git add -A && git commit -m "feat(model): add constants and course data model"
```

---

### Task 3: 形状と幾何

**Traces:** DES-04, REQ-PRT-02, REQ-PRT-03, REQ-PRT-11, AG-01

**Files:**
- Create: `src/model/geometry.ts`, `src/physics/colliders.ts`
- Test: `tests/model/geometry.test.ts`, `tests/physics/colliders.test.ts`

**Interfaces:**
- Consumes: Task 2 の型
- Produces（`geometry.ts`）:
  - `localToWorld(pose: Pose, p: Vec2): Vec2`、`worldToLocal(pose: Pose, p: Vec2): Vec2`
  - `partOutline(part: Part): Vec2[]`（ローカル座標の凸多角形）
  - `partAabb(part: Part): { minX: number; minY: number; maxX: number; maxY: number }`
  - `pointInPart(part: Part, p: Vec2, tol: number): boolean`（tol は u）
  - `topmostPartAt(parts: Part[], p: Vec2, tol: number): Part | undefined`（配列の後ろほど上）
- Produces（`colliders.ts`）: `type ColliderSpec = { type: 'cuboid'; hx: number; hy: number } | { type: 'ball'; r: number } | { type: 'convex'; points: Vec2[] }`、`colliderSpec(part: Part): ColliderSpec`

- [ ] **Step 1: 失敗するテストを書く**

```ts
// tests/model/geometry.test.ts
it('rotating +90° maps local +x to world +y (y-down, clockwise)', () => {
  const w = localToWorld({ x: 2, y: 3, angle: Math.PI / 2 }, { x: 1, y: 0 });
  expect(w.x).toBeCloseTo(2); expect(w.y).toBeCloseTo(4);
  const back = worldToLocal({ x: 2, y: 3, angle: Math.PI / 2 }, w);
  expect(back.x).toBeCloseTo(1); expect(back.y).toBeCloseTo(0);
});
it('[REQ-PRT-02][REQ-PRT-03] triangle apex points up', () => {
  expect(partOutline(fixed('triangle', 0, 0, 1, 0.8))).toEqual([{ x: 0, y: -0.4 }, { x: 0.5, y: 0.4 }, { x: -0.5, y: 0.4 }]);
});
it('partAabb of a rect rotated 90° swaps its extents', () => {
  const a = partAabb(fixed('rect', 4, 4, 2, 0.2, Math.PI / 2));
  expect(a.maxX - a.minX).toBeCloseTo(0.2); expect(a.maxY - a.minY).toBeCloseTo(2);
});
it('[AG-01] a thin domino can be hit within the tolerance', () => {
  const d = free('rect', 5, 5, 0.15, 1.2);
  expect(pointInPart(d, { x: 5.25, y: 5 }, 0.23)).toBe(true);
  expect(pointInPart(d, { x: 5.25, y: 5 }, 0)).toBe(false);
});
it('topmostPartAt prefers the part drawn last', () => {
  const a = fixed('rect', 4, 4, 2, 2, 0, 'a'); const b = fixed('rect', 4, 4, 1, 1, 0, 'b');
  expect(topmostPartAt([a, b], { x: 4, y: 4 }, 0)!.id).toBe('b');
});
// tests/physics/colliders.test.ts
it('[REQ-PRT-11] a circle with w≠h becomes a 32-point ellipse, w=h stays a ball', () => {
  const s = colliderSpec(free('circle', 0, 0, 1, 0.5));
  expect(s.type).toBe('convex');
  if (s.type === 'convex') { expect(s.points).toHaveLength(32); expect(Math.max(...s.points.map(p => p.x))).toBeCloseTo(0.5); expect(Math.max(...s.points.map(p => p.y))).toBeCloseTo(0.25); }
  expect(colliderSpec(free('circle', 0, 0, 0.6, 0.6))).toEqual({ type: 'ball', r: 0.3 });
});
it('rects and force parts are cuboids', () => {
  expect(colliderSpec(fixed('rect', 0, 0, 2, 0.25))).toEqual({ type: 'cuboid', hx: 1, hy: 0.125 });
  expect(colliderSpec(force('fan', 0, 0))).toEqual({ type: 'cuboid', hx: 0.3, hy: 0.5 });
});
```

- [ ] **Step 2: 失敗を確認する** — Run: `npx vitest run tests/model/geometry.test.ts tests/physics/colliders.test.ts` / Expected: FAIL
- [ ] **Step 3: `geometry.ts` と `colliders.ts` を実装する**（楕円は角度 0 から等間隔 32 点。`pointInPart` はローカル座標で、多角形の内側か辺までの距離 ≤ tol）
- [ ] **Step 4: テストが通ることを確認する** — 同じコマンド / Expected: PASS
- [ ] **Step 5: `npm run trace` → コミット** — `git commit -m "feat(model): add part geometry and collider specs"`

---

### Task 4: 物理ワールド

**Traces:** DES-05, REQ-PHY-01, REQ-PHY-03, REQ-PHY-04, REQ-PRT-02, REQ-PRT-03, REQ-PRT-04, REQ-PRT-10, REQ-PRT-12, REQ-PRT-13, REQ-PRT-14, REQ-CRS-03, REQ-TEC-07, REQ-RAC-10, AG-03

**Files:**
- Create: `src/physics/rapier.ts`, `src/physics/world.ts`, `tests/helpers/physics.ts`（`run(w: PhysicsWorld, n: number): StepEvents` — n 回 step して全イベントを連結）
- Test: `tests/physics/world.test.ts`

**Interfaces:**
- Consumes: `colliderSpec`, `localToWorld`, config
- Produces（`rapier.ts`）: `initPhysics(): Promise<void>`（2回目以降は何もしない）、`getRapier(): typeof import('@dimforge/rapier2d-compat').default`（未初期化なら throw）
- Produces（`world.ts`）:
  - `interface StepEvents { hits: { marble: number; speed: number }[]; goalEnters: number[]; launches: { partId: string; kind: 'spring' | 'cannon' }[] }`
  - `interface MarbleBodyState { x: number; y: number; angle: number; vx: number; vy: number }`
  - `interface PhysicsWorld { step(): StepEvents; addMarble(index: number, at: Vec2, vel?: Vec2): void; removeMarble(index: number): void; marble(index: number): MarbleBodyState | null; partPoses(): Map<string, Pose>; pose(partId: string): Pose | null; bodyType(partId: string): 'fixed' | 'dynamic' | null; material(partId: string): { friction: number; restitution: number } | null; dispose(): void }`
  - `buildWorld(course: Course): PhysicsWorld`（`partPoses` は残っている自由部品だけ。`pose` は残っている任意の部品）

- [ ] **Step 1: 失敗するテストを書く**（`beforeAll(initPhysics)`。`run` は `tests/helpers/physics.ts`）

```ts
it('[REQ-PRT-02][REQ-PRT-03] body types follow mobility', () => {
  const w = buildWorld(course([fixed('rect', 4.5, 10, 2, 0.2, 0, 'f'), free('rect', 4.5, 5, 1, 0.2, 0, [], 'm')]));
  expect(w.bodyType('f')).toBe('fixed'); expect(w.bodyType('m')).toBe('dynamic');
});
it('[REQ-PRT-02] a fixed part never moves; [REQ-PRT-03] a free part falls', () => {
  const w = buildWorld(course([fixed('rect', 4.5, 10, 2, 0.2, 0, 'f'), free('rect', 4.5, 5, 1, 0.2, 0, [], 'm')]));
  run(w, 60);
  expect(w.pose('f')).toEqual({ x: 4.5, y: 10, angle: 0 }); expect(w.partPoses().has('f')).toBe(false);
  expect(w.partPoses().get('m')!.y).toBeGreaterThan(5.5);
});
it('[REQ-PHY-03] marbles pass through each other but rest on parts', () => {
  const w = buildWorld(course([floor(10)]));
  w.addMarble(0, { x: 4.5, y: 8 }); w.addMarble(1, { x: 4.5, y: 8 }); run(w, 240);
  const a = w.marble(0)!, b = w.marble(1)!;
  expect(a.y).toBeCloseTo(10 - 0.1 - 0.22, 1); expect(Math.abs(a.x - b.x)).toBeLessThan(0.01);
});
it('[REQ-PRT-04] a nailed free plank rotates around the nail', () => {
  const w = buildWorld(course([free('rect', 4.5, 10, 3, 0.2, 0, [{ x: -1, y: 0 }], 'p')])); run(w, 120);
  const pose = w.partPoses().get('p')!; const nail = localToWorld(pose, { x: -1, y: 0 });
  expect(Math.hypot(nail.x - 3.5, nail.y - 10)).toBeLessThan(0.03); expect(Math.abs(pose.angle)).toBeGreaterThan(0.3);
});
it('[REQ-TEC-07][AG-03] a fast marble does not tunnel through a thin floor', () => {
  const w = buildWorld(course([fixed('rect', 4.5, 10, 9, 0.05)])); w.addMarble(0, { x: 4.5, y: 2 }, { x: 0, y: 80 }); run(w, 120);
  expect(w.marble(0)!.y).toBeLessThan(10);
});
it('[REQ-CRS-03] side walls keep marbles and free parts inside', () => {
  const w = buildWorld(course([fixed('rect', 5, 8, 9, 0.2, 0.4), free('circle', 2, 6, 0.6, 0.6, 0, [], 'c')]));
  w.addMarble(0, { x: 8.5, y: 3 }, { x: 40, y: 0 }); run(w, 240);
  expect(w.marble(0)!.x).toBeLessThanOrEqual(9 - 0.22 + 0.02); expect(w.partPoses().get('c')!.x).toBeLessThanOrEqual(9 - 0.3 + 0.02);
});
it('[REQ-PRT-13] a free part that falls below the bottom is removed', () => {
  const w = buildWorld(course([free('rect', 4.5, 16, 1, 0.2, 0, [], 'm')], { height: 18 })); run(w, 120);
  expect(w.partPoses().has('m')).toBe(false); expect(w.bodyType('m')).toBeNull();
});
it('[REQ-PRT-13] a toppled domino stays on the floor', () => {
  const w = buildWorld(course([floor(10), domino(4.5, 10, 0.4, 'd')])); run(w, 240);
  const d = w.partPoses().get('d')!; expect(Math.abs(d.angle)).toBeGreaterThan(1.2); expect(d.y).toBeGreaterThan(9);
});
it('[REQ-PRT-14][REQ-PHY-01] a rolling marble topples a domino', () => {
  const w = buildWorld(course([floor(10), domino(5, 10, 0, 'd')])); w.addMarble(0, { x: 2, y: 9.68 }, { x: 4, y: 0 }); run(w, 240);
  expect(Math.abs(w.partPoses().get('d')!.angle)).toBeGreaterThan(Math.PI / 4);
});
it('[REQ-PHY-04] all marbles share one world of free parts', () => {
  const w = buildWorld(course([floor(10), domino(5, 10, 0, 'd')]));
  for (let i = 0; i < 8; i++) w.addMarble(i, { x: 1 + i * 0.5, y: 5 });
  expect([...w.partPoses().keys()]).toEqual(['d']);
});
it('[REQ-PRT-12] every part has the same material', () => {
  const w = buildWorld(course([fixed('rect', 4.5, 10, 2, 0.2, 0, 'f'), free('circle', 4.5, 5, 0.6, 0.6, 0, [], 'm')]));
  expect(w.material('f')).toEqual({ friction: FRICTION, restitution: RESTITUTION }); expect(w.material('m')).toEqual(w.material('f'));
});
it('[REQ-RAC-10] a marble landing on a part emits a hit; [REQ-PRT-10] entering the goal is reported', () => {
  const w = buildWorld(course([floor(10)], { goal: { x: 4.5, y: 20 } }));
  w.addMarble(0, { x: 4.5, y: 8 }); w.addMarble(1, { x: 4.5, y: 18 });
  const ev = run(w, 120);
  expect(ev.hits.some(h => h.marble === 0 && h.speed > 0)).toBe(true); expect(ev.goalEnters).toContain(1);
});
```

- [ ] **Step 2: 失敗を確認する** — Run: `npx vitest run tests/physics/world.test.ts` / Expected: FAIL
- [ ] **Step 3: `rapier.ts` と `world.ts` を実装する**

DES-05 のとおり。コライダーのハンドル → `{ kind: 'marble', index } | { kind: 'part', id } | { kind: 'wall' } | { kind: 'goal' } | { kind: 'sensor', id, role }` の表を持つ。衝突グループは `(membership << 16) | filter`（MARBLE=0x1, PART=0x2, WALL=0x4, SENSOR=0x8。マーブルの filter = PART|WALL|SENSOR、自由部品 = MARBLE|PART|WALL|SENSOR、固定部品 = MARBLE|PART、壁 = MARBLE|PART、ゴール = MARBLE）。マーブルとセンサーは `ActiveEvents.COLLISION_EVENTS`、`EventQueue` を `step` に渡し、接触開始で hits（速さはマーブルの線速度の大きさ）と goalEnters を作る。マーブル・自由部品は `setCcdEnabled(true)`。Rapier の正確なメソッド名と引数はインストールした版の型定義で確認する。

- [ ] **Step 4: テストが通ることを確認する** — 同じコマンド / Expected: PASS
- [ ] **Step 5: `npm run trace` → コミット** — `git commit -m "feat(physics): build Rapier world from a course"`

---

### Task 5: 力部品

**Traces:** DES-06, REQ-PHY-02, REQ-PRT-05, REQ-PRT-06, REQ-PRT-07, REQ-PRT-08

**Files:**
- Create: `src/physics/forces.ts`
- Modify: `src/physics/world.ts`（`buildWorld` で `ForceSystem` を作り、`step()` の前後で呼ぶ。`launches` を埋める）
- Test: `tests/physics/forces.test.ts`

**Interfaces:**
- Consumes: Task 4 の内部（剛体・コライダーの表）
- Produces: `cannonIntakeCenter(part: ForcePart): Vec2`、`cannonMuzzlePoint(part: ForcePart): Vec2`（どちらも世界座標）、`springNormal(part: ForcePart): Vec2`（ローカル −y を回した単位ベクトル）、`class ForceSystem`（world.ts 専用。`beforeStep(): void`、`onSensorEnter(sensorId: string, role: 'spring' | 'cannon', body): void`）

- [ ] **Step 1: 失敗するテストを書く**

```ts
it('[REQ-PRT-05] force parts are fixed bodies', () => {
  const w = buildWorld(course([force('spring', 2, 10, 0, 's'), force('cannon', 4, 10, 0, 'c'), force('fan', 6, 10, 0, 'f')]));
  expect(['s', 'c', 'f'].map(id => w.bodyType(id))).toEqual(['fixed', 'fixed', 'fixed']);
});
it('[REQ-PRT-06] a spring launches a marble along its normal', () => {
  const w = buildWorld(course([force('spring', 4.5, 10, 0, 's')])); w.addMarble(0, { x: 4.5, y: 8.5 });
  let minVy = 0, launched = false;
  for (let i = 0; i < 120; i++) { const e = w.step(); launched ||= e.launches.some(l => l.kind === 'spring'); minVy = Math.min(minVy, w.marble(0)!.vy); }
  expect(launched).toBe(true); expect(minVy).toBeLessThanOrEqual(-SPRING_SPEED * 0.9);
});
it('[REQ-PRT-06] a spring rotated 90° launches sideways', () => {
  const w = buildWorld(course([force('spring', 2, 10, Math.PI / 2, 's')])); w.addMarble(0, { x: 3, y: 10 }, { x: -5, y: 0 });
  let maxVx = -Infinity; for (let i = 0; i < 60; i++) { w.step(); maxVx = Math.max(maxVx, w.marble(0)!.vx); }
  expect(maxVx).toBeGreaterThanOrEqual(SPRING_SPEED * 0.9);
});
it('[REQ-PRT-07] a cannon fires an entering marble out of its muzzle, following its rotation', () => {
  for (const [angle, axis, sign] of [[0, 'vx', 1], [-Math.PI / 2, 'vy', -1]] as const) {
    const c = force('cannon', 4, 10, angle, 'c'); const w = buildWorld(course([c]));
    const intake = cannonIntakeCenter(c); w.addMarble(0, { x: intake.x, y: intake.y - 0.6 });
    let best = 0, launched = false;
    for (let i = 0; i < 90; i++) { const e = w.step(); launched ||= e.launches.some(l => l.kind === 'cannon'); best = Math.max(best, sign * w.marble(0)![axis]); }
    expect(launched).toBe(true); expect(best).toBeGreaterThanOrEqual(CANNON_SPEED * 0.9);
  }
});
it('[REQ-PRT-08] a fan pushes marbles inside its range only', () => {
  const w = buildWorld(course([floor(10), force('fan', 0.6, 9.4, 0, 'f')]));
  w.addMarble(0, { x: 2, y: 9.68 }); w.addMarble(1, { x: 6.5, y: 9.68 }); run(w, 60);
  expect(w.marble(0)!.x - 2).toBeGreaterThan(0.3); expect(Math.abs(w.marble(1)!.x - 6.5)).toBeLessThan(0.05);
});
it('[REQ-PHY-02][REQ-PRT-08] a fan also pushes free parts', () => {
  const w = buildWorld(course([floor(10), force('fan', 0.6, 9.4, 0, 'f'), free('circle', 2, 9.7, 0.4, 0.4, 0, [], 'b')])); run(w, 60);
  expect(w.partPoses().get('b')!.x - 2).toBeGreaterThan(0.2);
});
it('[REQ-PHY-02] without force parts a resting marble stays at rest', () => {
  const w = buildWorld(course([floor(10)])); w.addMarble(0, { x: 4.5, y: 9.68 }); run(w, 120);
  expect(Math.abs(w.marble(0)!.vx)).toBeLessThan(0.01);
});
```

- [ ] **Step 2: 失敗を確認する** — Run: `npx vitest run tests/physics/forces.test.ts` / Expected: FAIL
- [ ] **Step 3: `forces.ts` を実装し `world.ts` につなぐ**（DES-06 の寸法・速さ・間隔。扇風機は毎ステップ、範囲センサーと交差している dynamic 剛体に `mass × a × FIXED_DT` の力積を与える）
- [ ] **Step 4: テストが通ることを確認する**（Task 4 のテストも）— Run: `npx vitest run tests/physics` / Expected: PASS
- [ ] **Step 5: `npm run trace` → コミット** — `git commit -m "feat(physics): add spring, cannon and fan"`

---

### Task 6: レースシミュレーション

**Traces:** DES-07, REQ-PHY-05, REQ-RAC-01, REQ-RAC-06, REQ-RAC-07, REQ-PRT-09, REQ-PRT-10, REQ-RAC-10, AG-04

**Files:**
- Create: `src/sim/rng.ts`, `src/sim/raceSim.ts`
- Test: `tests/sim/raceSim.test.ts`

**Interfaces:**
- Consumes: `buildWorld`, `PhysicsWorld`, `StepEvents`
- Produces:
  - `mulberry32(seed: number): () => number`
  - `spawnPositions(start: Pose, rng: () => number): Vec2[]`（8点。i 番目は `x = start.x + (i − 3.5) × 0.6 + j`, `y = start.y + j'`、j は `(rng() × 2 − 1) × SPAWN_JITTER`）
  - `type MarbleStatus = 'running' | 'finished' | 'out' | 'unranked'`
  - `interface MarbleView { index: number; color: string; x: number; y: number; angle: number; status: MarbleStatus; rank: number | null }`
  - `type RaceEvent = { type: 'finish'; marble: number; rank: number } | { type: 'out'; marble: number; reason: 'fell' | 'stuck' } | { type: 'hit'; marble: number; speed: number } | { type: 'launch'; partId: string; kind: 'spring' | 'cannon' }`
  - `interface RaceResultEntry { marble: number; color: string; status: 'finished' | 'out' | 'unranked'; rank: number | null }`
  - `class RaceSim { constructor(course: Course, opts?: { rng?: () => number }); readonly time: number; step(): RaceEvent[]; marbles(): MarbleView[]; partPoses(): Map<string, Pose>; isOver(): boolean; end(): RaceResultEntry[]; result(): RaceResultEntry[]; dispose(): void }`（`result()` は finished を順位順 → unranked → out の順）

- [ ] **Step 1: 失敗するテストを書く**（`steps(sim, n)` は n 回 step してイベントを連結するヘルパー。`stuckCourse = course([floor(3)], { goal: { x: 4.5, y: 30 } })`）

```ts
it('[REQ-RAC-01] spawns eight marbles with distinct colors', () => {
  const s = new RaceSim(createCourse(1), { rng: mulberry32(1) });
  expect(s.marbles()).toHaveLength(8); expect(new Set(s.marbles().map(m => m.color)).size).toBe(8);
});
it('[REQ-PRT-09][REQ-PHY-05] the spawn row is centred on the start with ±0.01u jitter', () => {
  const start = { x: 4.5, y: 2, angle: 0 }; const a = spawnPositions(start, mulberry32(1));
  a.forEach((p, i) => { expect(Math.abs(p.x - (4.5 + (i - 3.5) * 0.6))).toBeLessThanOrEqual(0.01); expect(Math.abs(p.y - 2)).toBeLessThanOrEqual(0.01); });
  expect(spawnPositions(start, mulberry32(2))).not.toEqual(a);
});
it('[REQ-PHY-05] the same seed gives an identical race', () => {
  const c = course([fixed('rect', 4.5, 8, 6, 0.2, 0.3), fixed('circle', 3, 14, 0.8, 0.8)]);
  const a = new RaceSim(c, { rng: mulberry32(42) }), b = new RaceSim(c, { rng: mulberry32(42) });
  steps(a, 600); steps(b, 600); expect(a.marbles()).toEqual(b.marbles());
});
it('[REQ-PRT-10] marbles that touch the goal finish with unique ranks; [AG-04] the race is then over', () => {
  const s = new RaceSim(course([], { goal: { x: 4.5, y: 8 }, goalSize: { w: 9, h: 0.6 } }), { rng: mulberry32(3) });
  const ev = steps(s, 240);
  expect(ev.filter(e => e.type === 'finish')).toHaveLength(8);
  expect(s.marbles().map(m => m.rank).sort((x, y) => x! - y!)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]); expect(s.isOver()).toBe(true);
});
it('[REQ-RAC-06] a marble that falls below the bottom is out (fell)', () => {
  const s = new RaceSim(course([], { height: 18, goal: { x: 8.5, y: 16 }, goalSize: { w: 0.6, h: 0.6 } }), { rng: mulberry32(4) }); steps(s, 240);
  expect(s.marbles().every(m => m.status === 'out')).toBe(true); expect(s.isOver()).toBe(true);
});
it('[REQ-RAC-06] a marble that stays still for 10 s is out (stuck)', () => {
  const s = new RaceSim(stuckCourse, { rng: mulberry32(5) });
  steps(s, Math.round(9.5 / FIXED_DT)); expect(s.marbles().every(m => m.status === 'running')).toBe(true);
  const ev = steps(s, Math.round(1.5 / FIXED_DT));
  expect(s.marbles().every(m => m.status === 'out')).toBe(true); expect(ev.filter(e => e.type === 'out' && e.reason === 'stuck')).toHaveLength(8);
});
it('[REQ-RAC-07][AG-04] end() marks running marbles unranked and ends the race', () => {
  const s = new RaceSim(stuckCourse, { rng: mulberry32(6) }); steps(s, 60);
  const r = s.end(); expect(r.every(e => e.status === 'unranked' && e.rank === null)).toBe(true); expect(s.isOver()).toBe(true);
});
it('[REQ-RAC-10] hit events are forwarded', () => {
  const s = new RaceSim(stuckCourse, { rng: mulberry32(7) }); expect(steps(s, 120).some(e => e.type === 'hit')).toBe(true);
});
```

- [ ] **Step 2: 失敗を確認する** — Run: `npx vitest run tests/sim/raceSim.test.ts` / Expected: FAIL
- [ ] **Step 3: `rng.ts` と `raceSim.ts` を実装する**（DES-07。停止判定は `hypot(vx, vy) < STUCK_SPEED` の累積時間。ゴール・失格したマーブルは `removeMarble`。running が 0 になったら `isOver()`）
- [ ] **Step 4: テストが通ることを確認する** — 同じコマンド / Expected: PASS
- [ ] **Step 5: `npm run trace` → コミット** — `git commit -m "feat(sim): add race simulation with goal, out and end rules"`

---

### Task 7: ゴースト

**Traces:** DES-08, REQ-EDT-08, AG-02, REQ-ENV-04

**Files:**
- Create: `src/sim/ghosts.ts`
- Test: `tests/sim/ghosts.test.ts`

**Interfaces:**
- Consumes: `buildWorld`
- Produces: `interface Ghost { partId: string; pose: Pose | null }`、`computeGhosts(course: Course): Ghost[]`（動く自由部品だけ。null はコース外へ落ちて消える）

- [ ] **Step 1: 失敗するテストを書く**

```ts
it('[REQ-EDT-08] an upright domino on a floor has no ghost', () => {
  expect(computeGhosts(course([floor(10), domino(4.5, 10, 0, 'd')]))).toEqual([]);
});
it('[REQ-EDT-08][AG-02] a domino tilted 20° gets a ghost lying down', () => {
  const g = computeGhosts(course([floor(10), domino(4.5, 10, (20 * Math.PI) / 180, 'd')]));
  expect(g).toHaveLength(1); expect(g[0].partId).toBe('d'); expect(Math.abs(g[0].pose!.angle)).toBeGreaterThan(1.2);
});
it('[REQ-EDT-08] a free part in mid-air gets a ghost resting lower', () => {
  const g = computeGhosts(course([floor(10), free('rect', 4.5, 5, 1, 0.2, 0, [], 'm')]));
  expect(g[0].pose!.y).toBeGreaterThan(9.5);
});
it('[REQ-EDT-08] a free part that falls out of the course has a null ghost', () => {
  expect(computeGhosts(course([free('rect', 4.5, 30, 1, 0.2, 0, [], 'm')]))).toEqual([{ partId: 'm', pose: null }]);
});
it('[REQ-EDT-08] fixed and force parts never get ghosts', () => {
  expect(computeGhosts(course([fixed('rect', 4.5, 5, 1, 0.2), force('fan', 2, 5)]))).toEqual([]);
});
it('[REQ-ENV-04] 150 parts are evaluated within 200 ms', () => {
  const parts: Part[] = [];
  for (let i = 0; i < 15; i++) { parts.push(floor(5 + i * 2.2, `f${i}`)); for (let k = 0; k < 9; k++) parts.push(domino(0.5 + k, 5 + i * 2.2, 0, `d${i}-${k}`)); }
  const t = performance.now(); computeGhosts(course(parts, { height: 40 })); expect(performance.now() - t).toBeLessThan(200);
});
```

- [ ] **Step 2: 失敗を確認する** — Run: `npx vitest run tests/sim/ghosts.test.ts` / Expected: FAIL
- [ ] **Step 3: `computeGhosts` を実装する**（`GHOST_SECONDS / FIXED_DT` ステップ、閾値 `GHOST_POS_EPS`・`GHOST_ANGLE_EPS`、角度差は −π..π に正規化して比べる）
- [ ] **Step 4: テストが通ることを確認する** — 同じコマンド / Expected: PASS
- [ ] **Step 5: `npm run trace` → コミット** — `git commit -m "feat(sim): preview parts that will move (ghosts)"`

---

### Task 8: 吸着と配置検証

**Traces:** DES-09, REQ-EDT-06, REQ-EDT-07, REQ-PRT-04, REQ-CRS-03

**Files:**
- Create: `src/physics/query.ts`, `src/editor/placement.ts`
- Test: `tests/editor/placement.test.ts`

**Interfaces:**
- Consumes: `colliderSpec`, `partAabb`, `topmostPartAt`, `worldToLocal`, `isFree`
- Produces（`query.ts`）: `interface QueryWorld { castDown(part: Part, maxDistance: number): number | null; intersects(part: Part, filter: (other: Part) => boolean): boolean; dispose(): void }`、`buildQueryWorld(parts: Part[]): QueryWorld`（スタート・ゴールも矩形として含む）
- Produces（`placement.ts`）:
  - `type PlaceResult = { ok: true; part: Part } | { ok: false; reason: 'overlap' }`
  - `placePart(course: Course, candidate: Part): PlaceResult`（candidate と同じ id の既存部品は判定から除く）
  - `type NailResult = { ok: true; partId: string; local: Vec2 } | { ok: false; reason: 'no-free-part' }`
  - `placeNail(course: Course, point: Vec2): NailResult`

- [ ] **Step 1: 失敗するテストを書く**（`deg = (d: number) => (d * Math.PI) / 180`。床 `floor(10)` の上面は y=9.9）

```ts
it('[REQ-EDT-06] a free part within 5° of vertical or horizontal is straightened', () => {
  const c = course([]);
  expect((placePart(c, free('rect', 4.5, 5, 0.15, 1.2, deg(4))) as any).part.angle).toBe(0);
  expect((placePart(c, free('rect', 4.5, 5, 0.15, 1.2, deg(92))) as any).part.angle).toBeCloseTo(Math.PI / 2);
  expect((placePart(c, free('rect', 4.5, 5, 0.15, 1.2, deg(6))) as any).part.angle).toBeCloseTo(deg(6));
});
it('[REQ-EDT-06] fixed parts are not straightened', () => {
  expect((placePart(course([]), fixed('rect', 4.5, 5, 2, 0.2, deg(4))) as any).part.angle).toBeCloseTo(deg(4));
});
it('[REQ-EDT-06] a free part released 0.2u above a floor lands on it', () => {
  const r = placePart(course([floor(10)]), free('rect', 4.5, 9.1, 0.15, 1.2)); // 底 9.7
  expect(r.ok).toBe(true); expect((r as any).part.y).toBeCloseTo(9.9 - 0.6 - 0.002, 3);
});
it('[REQ-EDT-06] a free part slightly sunk into a floor is lifted onto it', () => {
  const r = placePart(course([floor(10)]), free('rect', 4.5, 9.35, 0.15, 1.2)); // 底 9.95
  expect(r.ok).toBe(true); expect((r as any).part.y).toBeCloseTo(9.298, 2);
});
it('[REQ-EDT-06] a free part far above everything stays where it was released', () => {
  expect((placePart(course([floor(10)]), free('rect', 4.5, 5, 1, 0.2)) as any).part.y).toBe(5);
});
it('[REQ-EDT-07] a free part overlapping a fixed part is rejected', () => {
  expect(placePart(course([floor(10)]), free('rect', 4.5, 10, 1, 0.5))).toEqual({ ok: false, reason: 'overlap' });
});
it('[REQ-EDT-07] fixed parts may overlap each other, including force parts and markers', () => {
  const c = course([fixed('rect', 4.5, 10, 4, 0.2, deg(30))]);
  expect(placePart(c, fixed('rect', 4.5, 10, 4, 0.2, deg(-30))).ok).toBe(true);
  expect(placePart(c, force('spring', 4.5, 10)).ok).toBe(true);
});
it('[REQ-EDT-07] a fixed part dropped onto a free part is rejected', () => {
  expect(placePart(course([free('rect', 4.5, 5, 1, 1, 0, [], 'm')]), fixed('rect', 4.5, 5, 2, 0.2)).ok).toBe(false);
});
it('[REQ-EDT-07] moving a part ignores its own previous position', () => {
  const m = free('rect', 4.5, 5, 1, 1, 0, [], 'm');
  expect(placePart(course([m]), { ...m, x: 4.7 }).ok).toBe(true);
});
it('[REQ-CRS-03] parts are kept inside the course bounds', () => {
  const c = course([]);
  const a = partAabb((placePart(c, free('rect', 8.8, 5, 2, 0.2)) as any).part); expect(a.maxX).toBeLessThanOrEqual(9 + 1e-9);
  const b = partAabb((placePart(c, fixed('rect', 4.5, -3, 2, 0.2)) as any).part); expect(b.minY).toBeGreaterThanOrEqual(-1e-9);
});
it('[REQ-PRT-04] a nail lands on the topmost free part under the point', () => {
  const c = course([fixed('rect', 4.5, 5, 4, 1, 0, 'f'), free('rect', 4.5, 8, 3, 0.2, 0, [], 'm')]);
  expect(placeNail(c, { x: 5.5, y: 8 })).toEqual({ ok: true, partId: 'm', local: { x: 1, y: 0 } });
  expect(placeNail(c, { x: 4.5, y: 5 })).toEqual({ ok: false, reason: 'no-free-part' });
  expect(placeNail(c, { x: 1, y: 20 })).toEqual({ ok: false, reason: 'no-free-part' });
});
```

- [ ] **Step 2: 失敗を確認する** — Run: `npx vitest run tests/editor/placement.test.ts` / Expected: FAIL
- [ ] **Step 3: `query.ts` と `placement.ts` を実装する**（DES-09 の手順 1〜4 の順。下方向の投射と交差は Rapier の shape cast / intersection クエリを使う）
- [ ] **Step 4: テストが通ることを確認する** — 同じコマンド / Expected: PASS
- [ ] **Step 5: `npm run trace` → コミット** — `git commit -m "feat(editor): snap and validate part placement"`

---

### Task 8b: 広い世界とスピード感への移行（改訂1）

**Traces:** DES-02, DES-03, DES-05, DES-06, DES-07, REQ-CRS-02, REQ-PRT-09, REQ-PRT-10, REQ-PRT-13, REQ-RAC-06, REQ-RAC-11

改訂1（横向き・広いコース・スピード感）に合わせて、Task 2・4・5・6 で作ったものを直す。テスト用の小さな世界（幅 9u）はテスト補助に残し、既存テストはそのまま通るようにする。

**Files:**
- Modify: `src/config.ts`, `src/model/course.ts`, `src/physics/world.ts`, `src/sim/raceSim.ts`, `tests/helpers/courses.ts`, `tests/model/course.test.ts`, `scripts/trace-lib.mjs`
- Create: `tests/physics/speed.test.ts`
- Test: `tests/model/course.test.ts`, `tests/physics/world.test.ts`, `tests/sim/raceSim.test.ts`, `tests/physics/speed.test.ts`, `tests/trace/trace-lib.test.ts`

**Interfaces:**
- `config.ts`:
  - 削除: `COURSE_WIDTH`, `SCREEN_HEIGHT`, `INITIAL_SCREENS`, `MAX_SCREENS`, `GOAL_INSET`
  - 追加: `WORLD_WIDTH = 160`, `WORLD_HEIGHT = 180`, `SCREEN_W = 16`, `SCREEN_H = 9`, `GOAL_DROP = 18`（= 2 × SCREEN_H）, `CAMERA_LOOKAHEAD = 0.3`（秒）, `CAMERA_LOOKAHEAD_MAX = 0.25`（見える幅・高さに対する割合）, `TRAIL_FRAMES = 8`, `TRAIL_MIN_SPEED = 6`
  - 変更: `START_POS = { x: 80, y: 3 }`, `GRAVITY = 40`, `SPRING_SPEED = 20`, `CANNON_SPEED = 23`, `FAN_ACCEL = 48`, `EDITOR_ZOOM = [0.25, 2.0]`, `CAMERA_SMOOTHING = 6`
- `course.ts`:
  - `createCourse` は `width = WORLD_WIDTH`, `height = WORLD_HEIGHT`、スタートは `START_POS`、ゴールは `(START_POS.x, START_POS.y + GOAL_DROP)`
  - `extendCourse` を削除
  - 追加: `courseBounds(course: Course): Aabb`（全部品の `partAabb` の和。部品が1つもなければ `START_POS` の大きさ 0 の箱）、`courseBottom(course: Course): number`（= `courseBounds(course).maxY`）
- `world.ts`: 自由部品を消す境目を `courseBottom(course) + PART_OUT_MARGIN` にする（作るときに1回計算）。壁は今のまま（x=0 と x=width、y は WALL_TOP〜height+PART_OUT_MARGIN）
- `raceSim.ts`: out(fell) の境目を `courseBottom(course) + MARBLE_OUT_MARGIN` にする（作るときに1回計算）。`MarbleView` に `vx: number; vy: number` を足す（走行中は剛体の速度、ゴール・失格後は 0。Task 11 のカメラの先読みが使う）
- `scripts/trace-lib.mjs`: 計画のタスク見出しの ID に `8b` のような英数字（数字を1つ以上含む。例 `3`, `8b`, `2.1`）を受け付ける。`TaskItem.n` は文字列にし、対応表の並びは計画に出てくる順のまま（このタスク自身の Traces が対応表に載るようにするため）
- `tests/helpers/courses.ts`: `COURSE_WIDTH` と `START_POS` を使わず、補助の中に `TEST_WIDTH = 9`、`TEST_START = { x: 4.5, y: 2 }` を持つ。`course()` に `width?: number`（既定 9）を足す。`floor(y)` は幅 `TEST_WIDTH`。既定値（height 36、start (4.5,2)、goal (4.5,height−2)）は変えない

- [ ] **Step 1: 失敗するテストを書く**（Task 2 の `extendCourse` のテストと、新規コースの幅・高さ・スタート・ゴールの位置を確かめていたテストは、下の内容に置き換える）

```ts
// tests/model/course.test.ts
it('[REQ-CRS-02][REQ-PRT-09][REQ-PRT-10] a new course is a 160×180 world with the start at the top centre and the goal two screens below', () => {
  const c = createCourse(1);
  expect([c.width, c.height]).toEqual([160, 180]);
  expect(c.parts.find(p => p.kind === 'start')).toMatchObject({ x: 80, y: 3 });
  expect(c.parts.find(p => p.kind === 'goal')).toMatchObject({ x: 80, y: 21 });
});
it('[REQ-RAC-06][REQ-PRT-13] courseBottom is the lowest edge of any part', () => {
  const c = course([fixed('rect', 4.5, 10, 2, 0.2), fixed('rect', 2, 20, 1, 1, Math.PI / 4)], { goal: { x: 4.5, y: 12 } });
  expect(courseBottom(c)).toBeCloseTo(20 + Math.SQRT1_2, 6);
});
// tests/sim/raceSim.test.ts
it('[REQ-RAC-06] a marble is out once it falls 2u below the lowest part, not the bottom of the world', () => {
  const s = new RaceSim(course([], { height: 180, goal: { x: 8.5, y: 6 }, goalSize: { w: 0.6, h: 0.6 } }), { rng: mulberry32(8) });
  steps(s, Math.round(0.8 / FIXED_DT)); // 一番下はゴールの下端 6.3 → 8.3 より下で失格。y=2 から落ちて 0.6 秒弱
  expect(s.marbles().every(m => m.status === 'out')).toBe(true);
});
// tests/physics/world.test.ts
it('[REQ-PRT-13] a free part is removed 5u below the lowest part even in a tall world', () => {
  const w = buildWorld(course([fixed('rect', 4.5, 10, 2, 0.2), free('rect', 7, 5, 1, 0.2, 0, [], 'm')], { height: 180, goal: { x: 4.5, y: 12 } }));
  run(w, Math.round(1.2 / FIXED_DT)); expect(w.partPoses().has('m')).toBe(false);
});
// tests/physics/speed.test.ts
it('[REQ-RAC-11] a marble rolls one screen width (16u) down a 20° slope within 2 s', () => {
  const a = (20 * Math.PI) / 180; const slope = fixed('rect', 13, 10, 24, 0.2, a, 's');
  const w = buildWorld(course([slope], { width: 30, height: 40, start: null, goal: null }));
  const p0 = localToWorld(slope, { x: -11, y: -0.1 - MARBLE_RADIUS - 0.01 }); w.addMarble(0, p0); run(w, Math.round(2 / FIXED_DT));
  const m = w.marble(0)!; expect((m.x - p0.x) * Math.cos(a) + (m.y - p0.y) * Math.sin(a)).toBeGreaterThanOrEqual(16);
});
it('[REQ-RAC-11] running marbles report their velocity', () => {
  const s = new RaceSim(course([], { goal: null }), { rng: mulberry32(9) }); steps(s, 30);
  expect(s.marbles().every(m => m.vy > 0)).toBe(true);
});
// tests/trace/trace-lib.test.ts
it('accepts task ids with letters such as 8b', () => {
  expect(extractTasks('### Task 8b: x\n\n**Traces:** DES-02, REQ-CRS-02\n').map(t => [t.n, t.traces])).toEqual([['8b', ['DES-02', 'REQ-CRS-02']]]);
});
```

- [ ] **Step 2: 失敗を確認する** — Run: `npx vitest run` / Expected: 上の新しいテストが FAIL（重力 25 では坂のテストが 16u に届かない）
- [ ] **Step 3: 上の Interfaces のとおりに直す**
- [ ] **Step 4: 全テストが通ることを確認する** — Run: `npx tsc --noEmit && npx vitest run` / Expected: PASS。重力と力部品の値が変わったことで既存テストのしきい値が合わなくなったら、要件の意味を弱めずに直し、変えたテストと理由を報告に書く
- [ ] **Step 5: `npm run trace` → コミット** — `git commit -m "refactor: move to a wide landscape world and faster physics"`

---

### Task 9: 編集ストア

**Traces:** DES-10, REQ-EDT-04, REQ-EDT-05, REQ-EDT-08, REQ-PRT-01, REQ-PRT-09, REQ-PRT-10, REQ-CRS-04

**Files:**
- Create: `src/editor/store.ts`
- Test: `tests/editor/store.test.ts`

**Interfaces:**
- Consumes: `placePart`, `placeNail`, `computeGhosts`, `findPart`
- Produces:
  - `type Selection = { kind: 'part'; partId: string } | { kind: 'nail'; partId: string; index: number }`
  - `type EditCommand = { type: 'add'; part: Part } | { type: 'update'; part: Part } | { type: 'delete'; partId: string } | { type: 'addNail'; point: Vec2 } | { type: 'moveNail'; partId: string; index: number; point: Vec2 } | { type: 'deleteNail'; partId: string; index: number }`（改訂1: extend はなくした）
  - `type ApplyResult = { ok: true } | { ok: false; reason: 'overlap' | 'protected' | 'no-free-part' | 'not-found' | 'mobility-change' }`
  - `class EditorStore { constructor(course: Course, deps: { onSave(course: Course): void }); readonly course: Course; readonly ghosts: Ghost[]; selection: Selection | null; apply(cmd: EditCommand): ApplyResult; undo(): boolean; canUndo(): boolean; subscribe(listener: () => void): () => void }`（コンストラクタでもゴーストを計算する）

- [ ] **Step 1: 失敗するテストを書く**（`mk = () => { const saves: Course[] = []; return { store: new EditorStore(course([floor(10)]), { onSave: c => saves.push(c) }), saves }; }`）

```ts
it('[REQ-CRS-04] a successful command requests a save with the new course', () => {
  const { store, saves } = mk(); expect(store.apply({ type: 'add', part: free('rect', 4.5, 5, 1, 0.2, 0, [], 'm') })).toEqual({ ok: true });
  expect(saves.at(-1)!.parts.some(p => p.id === 'm')).toBe(true);
});
it('[REQ-EDT-04] undo restores the previous course and keeps at most 50 steps', () => {
  const { store } = mk(); expect(store.canUndo()).toBe(false);
  store.apply({ type: 'add', part: free('rect', 4.5, 5, 1, 0.2, 0, [], 'm') }); expect(store.undo()).toBe(true);
  expect(store.course.parts.some(p => p.id === 'm')).toBe(false);
  for (let i = 0; i < 51; i++) store.apply({ type: 'add', part: fixed('rect', 4.5, 20 + i * 0.5, 1, 0.2, 0, `f${i}`) });
  let n = 0; while (store.undo()) n++; expect(n).toBe(50);
});
it('[REQ-PRT-01] update cannot change mobility', () => {
  const { store } = mk(); store.apply({ type: 'add', part: free('rect', 4.5, 5, 1, 0.2, 0, [], 'm') });
  const m = findPart(store.course, 'm') as ShapePart;
  expect(store.apply({ type: 'update', part: { ...m, mobility: 'fixed' } })).toEqual({ ok: false, reason: 'mobility-change' });
});
it('[REQ-PRT-09][REQ-PRT-10] start and goal can move but cannot be deleted, resized or rotated', () => {
  const { store } = mk(); const s = store.course.parts.find(p => p.kind === 'start')!;
  expect(store.apply({ type: 'delete', partId: s.id })).toEqual({ ok: false, reason: 'protected' });
  store.apply({ type: 'update', part: { ...s, x: 3, w: 1, angle: 1 } });
  expect(findPart(store.course, s.id)).toMatchObject({ x: 3, w: s.w, angle: 0 });
});
it('[REQ-EDT-08] ghosts are recomputed after each command', () => {
  const { store } = mk(); expect(store.ghosts).toEqual([]);
  store.apply({ type: 'add', part: domino(4.5, 10, (20 * Math.PI) / 180, 'd') }); expect(store.ghosts.map(g => g.partId)).toEqual(['d']);
});
it('[REQ-EDT-05] recomputing ghosts never moves parts in the course', () => {
  const { store } = mk(); store.apply({ type: 'add', part: domino(4.5, 10, (20 * Math.PI) / 180, 'd') });
  const placed = findPart(store.course, 'd'); store.apply({ type: 'add', part: fixed('rect', 4.5, 20, 1, 0.2, 0, 'f') });
  expect(findPart(store.course, 'd')).toEqual(placed); expect(store.ghosts).toHaveLength(1);
});
it('a rejected command changes nothing and saves nothing', () => {
  const { store, saves } = mk(); const before = store.course;
  expect(store.apply({ type: 'add', part: free('rect', 4.5, 10, 1, 0.5) }).ok).toBe(false);
  expect(store.course).toBe(before); expect(saves).toHaveLength(0); expect(store.canUndo()).toBe(false);
});
it('nails can be added, moved and deleted; deleting a selected part clears the selection', () => {
  const { store } = mk(); store.apply({ type: 'add', part: free('rect', 4.5, 5, 3, 0.2, 0, [], 'm') });
  expect(store.apply({ type: 'addNail', point: { x: 5, y: 5 } })).toEqual({ ok: true });
  expect((findPart(store.course, 'm') as ShapePart).nails).toEqual([{ x: 0.5, y: 0 }]);
  expect(store.apply({ type: 'moveNail', partId: 'm', index: 0, point: { x: 4, y: 5 } })).toEqual({ ok: true });
  expect(store.apply({ type: 'deleteNail', partId: 'm', index: 0 })).toEqual({ ok: true });
  store.selection = { kind: 'part', partId: 'm' }; store.apply({ type: 'delete', partId: 'm' }); expect(store.selection).toBeNull();
});
```

- [ ] **Step 2: 失敗を確認する** — Run: `npx vitest run tests/editor/store.test.ts` / Expected: FAIL
- [ ] **Step 3: `EditorStore` を実装する**（DES-10。moveNail は移動先が同じ部品の内側でなければ `no-free-part`）
- [ ] **Step 4: テストが通ることを確認する** — 同じコマンド / Expected: PASS
- [ ] **Step 5: `npm run trace` → コミット** — `git commit -m "feat(editor): add editor store with commands and undo"`

---

### Task 10: 描画

**Traces:** DES-15, REQ-CRS-01, REQ-CRS-02, REQ-CRS-03, REQ-PRT-02, REQ-PRT-03, REQ-EDT-03, REQ-EDT-08, REQ-RAC-11, REQ-ENV-04

**Files:**
- Create: `src/render/view.ts`, `src/render/handles.ts`, `src/render/textures.ts`, `src/render/renderer.ts`
- Test: `tests/render/view.test.ts`

**Interfaces:**
- Consumes: geometry（`partAabb`, `Aabb`）, `courseBounds`, `Ghost`, `Selection`
- Produces（`view.ts`）:
  - `interface Viewport { width: number; height: number }`（CSS px。canvas の表示領域）
  - `interface CameraView { cx: number; cy: number; zoom: number }`
  - `baseScale(vp: Viewport): number`（= `vp.height / SCREEN_H`。zoom 1 で縦 9u が見える）
  - `worldToScreen(p: Vec2, view: CameraView, vp: Viewport): Vec2`、`screenToWorld(p: Vec2, view: CameraView, vp: Viewport): Vec2`
  - `visibleSize(vp: Viewport, zoom: number): { w: number; h: number }`（u）
  - `explorableBounds(course: Course): Aabb`（`courseBounds` を左右に `SCREEN_W`、上下に `SCREEN_H` 広げ、`[0, width] × [0, height]` で切る）
  - `clampView(view: CameraView, vp: Viewport, bounds: Aabb, zoomRange: readonly [number, number]): CameraView`（zoom を範囲に収め、見える範囲が bounds に収まるよう中心を動かす。見える範囲のほうが大きい軸は bounds の中央に置く）
  - `isOnScreen(box: Aabb, view: CameraView, vp: Viewport): boolean`（描く部品を選ぶ）
- Produces（`handles.ts`）: `type HandleId = 'nw' | 'ne' | 'sw' | 'se' | 'rotate' | 'trash'`、`handlePositions(part: Part, view: CameraView, vp: Viewport): Record<HandleId, Vec2>`（画面座標。四すみは選択枠（部品の外形を各辺 4px 広げた矩形）の角、rotate は上辺中央からローカル上向きに 36px、trash は ne から右上へ 28px）
- Produces（`renderer.ts`）: `interface MarbleDraw { x: number; y: number; angle: number; color: string; trail?: Vec2[] }`（trail は古い順の世界座標。空か省略なら残像なし）、`interface Scene { course: Course; poses?: Map<string, Pose>; removed?: Set<string>; marbles?: MarbleDraw[]; ghosts?: Ghost[]; selection?: Selection | null; preview?: { part: Part; rejected: boolean } | null; showSpawn?: boolean }`、`class Renderer { constructor(canvas: HTMLCanvasElement); resize(vp: Viewport, dpr: number): void; draw(scene: Scene, view: CameraView): void }`、`renderThumbnail(course: Course, width: number, height: number): string`

- [ ] **Step 1: 失敗するテストを書く**（vp は iPhone 14 Pro 横向きの canvas 相当。`c` は `course([fixed('rect', 80, 30, 2, 0.2)], { width: 160, height: 180, start: { x: 80, y: 3 }, goal: { x: 80, y: 21 } })`。courseBounds は x 77.6〜82.4、y 2.6〜30.1）

```ts
const vp = { width: 844, height: 390 };
it('[REQ-CRS-01] at zoom 1 one screen height (9u) is visible and the width follows the aspect ratio', () => {
  expect(baseScale(vp)).toBeCloseTo(390 / 9); const s = visibleSize(vp, 1);
  expect(s.h).toBeCloseTo(9); expect(s.w).toBeCloseTo((844 * 9) / 390);
});
it('screenToWorld inverts worldToScreen', () => {
  const v = { cx: 50, cy: 20, zoom: 1.7 }; const s = worldToScreen({ x: 47, y: 25 }, v, vp); const w = screenToWorld(s, v, vp);
  expect(w.x).toBeCloseTo(47); expect(w.y).toBeCloseTo(25);
});
it('[REQ-CRS-02] the explorable area is the parts plus one screen on every side, inside the world', () => {
  const b = explorableBounds(c);
  expect(b.minX).toBeCloseTo(61.6); expect(b.maxX).toBeCloseTo(98.4); expect(b.minY).toBe(0); expect(b.maxY).toBeCloseTo(39.1);
});
it('[REQ-CRS-02] placing a part near the edge grows the explorable area', () => {
  expect(explorableBounds({ ...c, parts: [...c.parts, fixed('rect', 100, 30, 2, 0.2)] }).maxX).toBeCloseTo(117);
});
it('[REQ-CRS-01][REQ-CRS-03] clampView keeps the view inside the explorable area and the zoom in range', () => {
  const b = explorableBounds(c);
  const v = clampView({ cx: 500, cy: -50, zoom: 9 }, vp, b, [0.25, 2]); const s = visibleSize(vp, 2);
  expect(v.zoom).toBe(2); expect(v.cx).toBeCloseTo(b.maxX - s.w / 2); expect(v.cy).toBeCloseTo(b.minY + s.h / 2);
  const wide = clampView({ cx: 0, cy: 0, zoom: 0.25 }, vp, b, [0.25, 2]); // 見える範囲 約 77.9u × 36u。横は範囲より広い
  expect(wide.cx).toBeCloseTo((b.minX + b.maxX) / 2); expect(wide.cy).toBeCloseTo(b.minY + 18);
});
it('[REQ-ENV-04] only parts whose box touches the screen are drawn', () => {
  const v = { cx: 80, cy: 10, zoom: 1 };
  expect(isOnScreen({ minX: 79, minY: 9, maxX: 81, maxY: 11 }, v, vp)).toBe(true);
  expect(isOnScreen({ minX: 120, minY: 9, maxX: 121, maxY: 11 }, v, vp)).toBe(false);
});
it('[REQ-EDT-03] the rotate handle sits 36px above the top centre and the trash beyond the top-right corner', () => {
  const v = { cx: 4.5, cy: 10, zoom: 1 }; const h = handlePositions(fixed('rect', 4.5, 10, 2, 0.4), v, vp);
  const top = worldToScreen({ x: 4.5, y: 9.8 }, v, vp);
  expect(h.rotate.x).toBeCloseTo(top.x); expect(top.y - 4 - h.rotate.y).toBeCloseTo(36);
  expect(h.trash.x).toBeGreaterThan(h.ne.x); expect(h.trash.y).toBeLessThan(h.ne.y);
});
```

- [ ] **Step 2: 失敗を確認する** — Run: `npx vitest run tests/render/view.test.ts` / Expected: FAIL
- [ ] **Step 3: `view.ts` と `handles.ts` を実装する**
- [ ] **Step 4: テストが通ることを確認する** — 同じコマンド / Expected: PASS
- [ ] **Step 5: `textures.ts` と `renderer.ts` を実装する**（DES-15。背景は世界座標に固定した模様（1u ごとの点、4u ごとの薄い線）で、世界の外は暗い色。部品は `isOnScreen(partAabb(part))` のものだけ描き、外接矩形は部品オブジェクトごとに WeakMap で覚える。マーブルは色の球＋回転とともに回る白い筋、`trail` があれば古いほど薄く描く。部品の見た目は `.superpowers/brainstorm/1143-1797040955/content/editor-layout.html` の A に合わせる。単体テストは置かず、Task 15・16 の画面確認で見る）
- [ ] **Step 6: 型チェック** — Run: `npx tsc --noEmit` / Expected: エラーなし
- [ ] **Step 7: `npm run trace` → コミット** — `git commit -m "feat(render): add view transforms, handles and canvas renderer"`

---

### Task 11: レースカメラ

**Traces:** DES-13, REQ-RAC-02, REQ-RAC-03, REQ-RAC-04, REQ-RAC-11, AG-04

**Files:**
- Create: `src/race/camera.ts`
- Test: `tests/race/camera.test.ts`

**Interfaces:**
- Consumes: `Viewport`, `CameraView`, `visibleSize`, `clampView`, `Aabb`
- Produces: `interface CameraFrame { marbles: { x: number; y: number; vx: number; vy: number; active: boolean }[]; goal: Vec2; firstFinishSeen: boolean }`、`class RaceCamera { constructor(vp: Viewport, bounds: Aabb, initial: CameraView); readonly mode: 'auto' | 'goal' | 'manual'; readonly view: CameraView; target(frame: CameraFrame): CameraView; update(dt: number, frame: CameraFrame): CameraView; manualPan(dxPx: number, dyPx: number): void; manualPinch(scale: number, centerPx: Vec2): void }`（bounds はレース画面が `explorableBounds(course)` を渡す）

- [ ] **Step 1: 失敗するテストを書く**（vp 844×390、`B = { minX: 0, minY: 0, maxX: 160, maxY: 180 }`。`ms = (pts: [number, number][], active = true) => pts.map(([x, y]) => ({ x, y, vx: 0, vy: 0, active }))`、`f = (marbles, firstFinishSeen = false) => ({ marbles, goal: { x: 80, y: 170 }, firstFinishSeen })`、`mk = () => new RaceCamera(vp, B, { cx: 80, cy: 8, zoom: 1 })`）

```ts
it('[REQ-RAC-02] frames every active marble in both directions', () => {
  const t = mk().target(f(ms([[70, 10], [95, 20]]))); const s = visibleSize(vp, t.zoom);
  expect(t.cx - s.w / 2).toBeLessThanOrEqual(70); expect(t.cx + s.w / 2).toBeGreaterThanOrEqual(95);
  expect(t.cy - s.h / 2).toBeLessThanOrEqual(10); expect(t.cy + s.h / 2).toBeGreaterThanOrEqual(20); expect(t.zoom).toBeLessThan(1);
});
it('[REQ-RAC-02] finished or out marbles are ignored', () => {
  const t = mk().target(f([...ms([[80, 12], [82, 14]]), ...ms([[20, 160]], false)]));
  expect(t.cx).toBeCloseTo(81, 0); expect(t.cy).toBeCloseTo(13, 0);
});
it('[REQ-RAC-02] when the marbles spread too far it frames the largest cluster', () => {
  const cam = mk();
  const t = cam.target(f(ms([[80, 20], [81, 21], [82, 22], [83, 23], [84, 24], [20, 120], [21, 121], [22, 122]])));
  expect(t.zoom).toBe(0.5); expect(t.cx).toBeGreaterThan(70); expect(t.cy).toBeLessThan(40);
  expect(cam.target(f(ms([[80, 20], [81, 21], [82, 22], [83, 23], [20, 120], [21, 121], [22, 122], [23, 123]]))).cy).toBeGreaterThan(100); // 同数なら先へ進んだ側
});
it('[REQ-RAC-11] the camera looks ahead in the direction the marbles move', () => {
  const cam = mk(); const still = cam.target(f(ms([[80, 50]])));
  const moving = cam.target(f([{ x: 80, y: 50, vx: 20, vy: 0, active: true }]));
  expect(moving.cx - still.cx).toBeCloseTo(Math.min(20 * CAMERA_LOOKAHEAD, visibleSize(vp, moving.zoom).w * CAMERA_LOOKAHEAD_MAX), 3);
  expect(moving.cy).toBeCloseTo(still.cy, 6);
});
it('[REQ-RAC-03] holds on the goal for 2 s after the first finish', () => {
  const cam = mk(); cam.update(1, f(ms([[80, 40]]), true)); expect(cam.mode).toBe('goal');
  const g = cam.target(f(ms([[80, 40]]), true)); const want = clampView({ cx: 80, cy: 170, zoom: 1 }, vp, B, RACE_ZOOM);
  expect(g.cx).toBeCloseTo(want.cx, 3); expect(g.cy).toBeCloseTo(want.cy, 3);
  cam.update(1.1, f(ms([[80, 40]]), true)); expect(cam.mode).toBe('auto');
});
it('[REQ-RAC-04][AG-04] a manual pan takes over and auto returns after 3 s without touch', () => {
  const cam = mk(); cam.manualPan(0, -100); expect(cam.mode).toBe('manual');
  cam.update(2.9, f(ms([[80, 40]]))); expect(cam.mode).toBe('manual'); cam.update(0.2, f(ms([[80, 40]]))); expect(cam.mode).toBe('auto');
});
it('update eases toward the target instead of jumping', () => {
  const cam = mk(); const v = cam.update(1 / 60, f(ms([[100, 60]]))); const t = cam.target(f(ms([[100, 60]])));
  expect(v.cx).toBeGreaterThan(80); expect(v.cx).toBeLessThan(t.cx); expect(v.cy).toBeGreaterThan(8); expect(v.cy).toBeLessThan(t.cy);
});
```

ゴールを映している間の目標は「ゴール中心・zoom 1」を `clampView` に通したもの。先読みは自動のときだけで、走行中マーブルの平均速度 × `CAMERA_LOOKAHEAD` を、縦横それぞれ見える幅・高さ × `CAMERA_LOOKAHEAD_MAX` までに抑えて中心に足す（`clampView` の前）。

- [ ] **Step 2: 失敗を確認する** — Run: `npx vitest run tests/race/camera.test.ts` / Expected: FAIL
- [ ] **Step 3: `RaceCamera` を実装する**（DES-13。目標はすべて `clampView(..., bounds, RACE_ZOOM)` を通す。なめらかさは `1 − exp(−CAMERA_SMOOTHING·dt)`）
- [ ] **Step 4: テストが通ることを確認する** — 同じコマンド / Expected: PASS
- [ ] **Step 5: `npm run trace` → コミット** — `git commit -m "feat(race): add race camera"`

---

### Task 12: 保存

**Traces:** DES-17, REQ-CRS-04, REQ-TEC-02, REQ-TEC-03, REQ-TEC-08

**Files:**
- Create: `src/storage/repository.ts`, `src/storage/autosave.ts`
- Test: `tests/storage/repository.test.ts`, `tests/storage/autosave.test.ts`

**Interfaces:**
- Consumes: `parseCourse`
- Produces:
  - `interface CourseListItem { id: string; seq: number; updatedAt: number; thumbnail: string | null }`
  - `interface CourseRepository { list(): Promise<CourseListItem[]>; get(id: string): Promise<Course | null>; put(course: Course, thumbnail?: string): Promise<void>; remove(id: string): Promise<void>; nextSeq(): Promise<number> }`
  - `class IdbCourseRepository implements CourseRepository { constructor(dbName?: string) }`（既定 `'marblerun'`、ストア `'kv'`、キー `course:<id>` / `thumb:<id>`）
  - `class Autosaver { constructor(repo: CourseRepository, makeThumbnail: (c: Course) => string | undefined, delayMs?: number); schedule(course: Course): void; flush(): Promise<void> }`

- [ ] **Step 1: 失敗するテストを書く**（repository は `import 'fake-indexeddb/auto'`、テストごとに別の dbName。autosave は `vi.useFakeTimers()` と呼び出しを記録する偽リポジトリ）

```ts
it('[REQ-CRS-04] stores several courses and lists them newest first with thumbnails', async () => {
  const r = new IdbCourseRepository(dbName());
  await r.put(createCourse(1, { id: 'a', now: 1 }), 'data:a'); await r.put(createCourse(2, { id: 'b', now: 2 }));
  expect(await r.list()).toEqual([{ id: 'b', seq: 2, updatedAt: 2, thumbnail: null }, { id: 'a', seq: 1, updatedAt: 1, thumbnail: 'data:a' }]);
  expect(await r.nextSeq()).toBe(3);
});
it('[REQ-TEC-02] data survives a new repository instance', async () => {
  const name = dbName(); await new IdbCourseRepository(name).put(createCourse(1, { id: 'a' }));
  expect((await new IdbCourseRepository(name).get('a'))!.id).toBe('a');
});
it('[REQ-TEC-08] corrupted entries are skipped instead of breaking the list', async () => {
  const name = dbName(); const r = new IdbCourseRepository(name); await r.put(createCourse(1, { id: 'a' }));
  await set('course:x', { broken: true }, createStore(name, 'kv'));
  expect((await r.list()).map(i => i.id)).toEqual(['a']); expect(await r.get('x')).toBeNull();
});
it('remove deletes the course and its thumbnail; an empty repository starts at seq 1', async () => {
  const r = new IdbCourseRepository(dbName()); expect(await r.nextSeq()).toBe(1);
  await r.put(createCourse(1, { id: 'a' }), 'data:a'); await r.remove('a'); expect(await r.list()).toEqual([]);
});
// tests/storage/autosave.test.ts
it('[REQ-CRS-04] autosave batches changes made within 500 ms into one save of the latest course', async () => {
  const repo = fakeRepo(); const s = new Autosaver(repo, () => 'thumb', 500);
  s.schedule(c1); s.schedule(c2); s.schedule(c3); await vi.advanceTimersByTimeAsync(499); expect(repo.puts).toHaveLength(0);
  await vi.advanceTimersByTimeAsync(1); expect(repo.puts).toEqual([[c3, 'thumb']]);
});
it('[REQ-TEC-02] flush saves the pending course immediately (used when the app is hidden)', async () => {
  const repo = fakeRepo(); const s = new Autosaver(repo, () => undefined, 500);
  s.schedule(c1); await s.flush(); expect(repo.puts).toEqual([[c1, undefined]]); await vi.advanceTimersByTimeAsync(600); expect(repo.puts).toHaveLength(1);
});
```

- [ ] **Step 2: 失敗を確認する** — Run: `npx vitest run tests/storage` / Expected: FAIL
- [ ] **Step 3: `repository.ts` と `autosave.ts` を実装する**（`list` は `entries()` から `course:` を `parseCourse` に通し、失敗は捨てる）
- [ ] **Step 4: テストが通ることを確認する** — 同じコマンド / Expected: PASS
- [ ] **Step 5: `npm run trace` → コミット** — `git commit -m "feat(storage): add IndexedDB repository and autosave"`

---

### Task 13: アプリの骨組み・コース一覧・文言

**Traces:** DES-01, DES-12, REQ-ENV-01, REQ-ENV-02, REQ-CRS-04

**Files:**
- Create: `src/app/router.ts`, `src/app/copy.ts`, `src/app/listScreen.ts`, `src/app/editorScreen.ts`（仮: 上部バーの ＜ だけ。Task 15 で置き換える）, `src/app/style.css`, `src/app/debug.ts`, `playwright.config.ts`
- Modify: `src/app/main.ts`, `index.html`
- Test: `tests/app/copy.test.ts`, `e2e/list.spec.ts`

**Interfaces:**
- Consumes: `IdbCourseRepository`, `Autosaver`, `createCourse`, `initPhysics`, `renderThumbnail`
- Produces:
  - `COPY`（Global Constraints の値。`as const`）
  - `type Route = { name: 'list' } | { name: 'editor'; courseId: string } | { name: 'race'; courseId: string }`（URL ハッシュ `#/`, `#/edit/<id>`, `#/race/<id>`）
  - `interface Screen { mount(root: HTMLElement): void; unmount(): void }`
  - `interface AppContext { repo: CourseRepository; autosaver: Autosaver }`（Task 17 で `sound` を足す）
  - `class Router { constructor(root: HTMLElement, ctx: AppContext, factories: { list(ctx: AppContext, r: Router): Screen; editor(ctx: AppContext, r: Router, courseId: string): Screen; race(ctx: AppContext, r: Router, courseId: string): Screen }); go(route: Route): void; start(): void }`
  - `createListScreen(ctx: AppContext, router: Router): Screen`
  - `setDebug(key: string, value: unknown): void`（`import.meta.env.MODE === 'e2e'` のときだけ `window.__mr[key] = value`）。`main.ts` で `setDebug('ctx', ctx)`（E2E がコースを直接 `ctx.repo` に入れるため）
- E2E の約束: 一覧のカードは `data-testid="course-card"`、新規ボタンは `role=button name=COPY.newCourse`、削除ボタンは `aria-label=COPY.delete`

- [ ] **Step 1: 失敗するテストを書く**

```ts
// tests/app/copy.test.ts
it('[REQ-ENV-01] every UI string is hiragana only', () => {
  for (const s of Object.values(COPY)) expect(s).toMatch(/^[ぁ-ゟー　 ？！、。]+$/u);
});
// e2e/list.spec.ts（beforeEach: page.goto('./') → IndexedDB を消して再読込）
test('[REQ-CRS-04] a new course opens and then appears in the list with its number', async ({ page }) => {
  await page.getByRole('button', { name: 'あたらしく つくる' }).click();
  await expect(page).toHaveURL(/#\/edit\//); await page.getByRole('button', { name: 'もどる' }).click();
  await expect(page.getByTestId('course-card')).toHaveCount(1); await expect(page.getByTestId('course-card')).toContainText('1');
});
test('[REQ-CRS-04] deleting a course asks for confirmation first', async ({ page }) => {
  await page.getByRole('button', { name: 'あたらしく つくる' }).click(); await page.getByRole('button', { name: 'もどる' }).click();
  await page.getByRole('button', { name: 'けす' }).first().click(); await expect(page.getByText('けしても いい？')).toBeVisible();
  await page.getByRole('button', { name: 'やめる' }).click(); await expect(page.getByTestId('course-card')).toHaveCount(1);
  await page.getByRole('button', { name: 'けす' }).first().click(); await page.getByRole('dialog').getByRole('button', { name: 'けす' }).click();
  await expect(page.getByTestId('course-card')).toHaveCount(0);
});
test('[REQ-ENV-02] portrait shows the rotate overlay', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await expect(page.getByText('よこに してね')).toBeVisible();
});
```

- [ ] **Step 2: `playwright.config.ts` を書く**

projects: `{ name: 'iphone', use: { ...devices['iPhone 14 Pro landscape'] } }`, `{ name: 'android', use: { ...devices['Pixel 7 landscape'] } }`（改訂1: 横向き）。`webServer: { command: 'npm run build:e2e && npx vite preview --mode e2e --port 4173 --strictPort', url: 'http://localhost:4173/marblerun-factory/', reuseExistingServer: true }`。`use.baseURL = 'http://localhost:4173/marblerun-factory/'`。初回は `npx playwright install webkit chromium`。

- [ ] **Step 3: 失敗を確認する** — Run: `npx vitest run tests/app/copy.test.ts && npx playwright test e2e/list.spec.ts` / Expected: FAIL
- [ ] **Step 4: 骨組みを実装する**

`main.ts`: `await initPhysics()` → ctx 作成 → `Router.start()`。`visibilitychange` で hidden になったら `ctx.autosaver.flush()`（Review Focus）。`style.css`: 全画面、`touch-action: none`、`overscroll-behavior: none`、`user-select: none`、`env(safe-area-inset-*)`、`@media (orientation: portrait)` で `.rotate-overlay` を表示（改訂1）。一覧のカードは横長サムネイル（16:9）で横に並べて折り返す。`index.html`: `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no">`。削除確認は `role="dialog"`。

- [ ] **Step 5: テストが通ることを確認する** — 同じコマンド / Expected: PASS（iphone・android 両 project）
- [ ] **Step 6: `npm run trace` → コミット** — `git commit -m "feat(app): add router, course list and hiragana copy"`

---

### Task 14: ジェスチャ認識と当たり判定

**Traces:** DES-11, REQ-EDT-03, AG-01

**Files:**
- Create: `src/editor/gestures.ts`
- Test: `tests/editor/gestures.test.ts`

**Interfaces:**
- Consumes: `handlePositions`, `pointInPart`, `worldToScreen`, `screenToWorld`, `baseScale`
- Produces:
  - `type HitTarget = { kind: 'handle'; handle: HandleId; partId: string } | { kind: 'nail'; partId: string; index: number } | { kind: 'part'; partId: string } | { kind: 'empty' }`
  - `interface PointerSample { type: 'down' | 'move' | 'up' | 'cancel'; id: number; x: number; y: number }`（canvas の CSS px）
  - `type GestureIntent = { type: 'tap'; target: HitTarget } | { type: 'dragStart' | 'dragMove' | 'dragEnd'; target: HitTarget; x: number; y: number } | { type: 'dragCancel'; target: HitTarget } | { type: 'pinch'; scale: number; cx: number; cy: number; dx: number; dy: number }`（pinch の値は前回の pinch からの増分）
  - `class GestureRecognizer { constructor(hitTest: (x: number, y: number) => HitTarget); handle(s: PointerSample): GestureIntent[] }`
  - `hitTestEditor(course: Course, selection: Selection | null, view: CameraView, vp: Viewport, p: Vec2): HitTarget`（優先順: trash → rotate → 四すみ → くぎ（半径 `HANDLE_HIT_PX`）→ 部品（許容 `PART_HIT_TOLERANCE_PX` を u に換算）→ empty。ハンドルは選択中の部品のものだけ）

- [ ] **Step 1: 失敗するテストを書く**

```ts
const part = (id = 'p'): HitTarget => ({ kind: 'part', partId: id });
it('[REQ-EDT-03] a press without movement is a tap', () => {
  const g = new GestureRecognizer(() => part());
  expect(g.handle({ type: 'down', id: 1, x: 10, y: 10 })).toEqual([]);
  expect(g.handle({ type: 'up', id: 1, x: 12, y: 11 })).toEqual([{ type: 'tap', target: part() }]);
});
it('[REQ-EDT-03] moving more than 6px turns the press into a drag', () => {
  const g = new GestureRecognizer(() => part()); g.handle({ type: 'down', id: 1, x: 10, y: 10 });
  expect(g.handle({ type: 'move', id: 1, x: 13, y: 10 })).toEqual([]);
  expect(g.handle({ type: 'move', id: 1, x: 20, y: 10 }).map(i => i.type)).toEqual(['dragStart', 'dragMove']);
  expect(g.handle({ type: 'up', id: 1, x: 22, y: 10 })).toEqual([{ type: 'dragEnd', target: part(), x: 22, y: 10 }]);
});
it('[REQ-EDT-03] dragging empty space is a drag on empty (scroll)', () => {
  const g = new GestureRecognizer(() => ({ kind: 'empty' })); g.handle({ type: 'down', id: 1, x: 0, y: 0 });
  expect(g.handle({ type: 'move', id: 1, x: 0, y: 30 })[0]).toMatchObject({ type: 'dragStart', target: { kind: 'empty' } });
});
it('[REQ-EDT-03] a second finger cancels the drag and starts a pinch', () => {
  const g = new GestureRecognizer(() => part()); g.handle({ type: 'down', id: 1, x: 100, y: 100 }); g.handle({ type: 'move', id: 1, x: 120, y: 100 });
  expect(g.handle({ type: 'down', id: 2, x: 200, y: 100 })).toEqual([{ type: 'dragCancel', target: part() }]);
  const p = g.handle({ type: 'move', id: 2, x: 280, y: 100 })[0]; expect(p).toMatchObject({ type: 'pinch' }); expect((p as any).scale).toBeCloseTo(2); // 指の間隔 80 → 160
});
it('a cancelled pointer cancels the drag', () => {
  const g = new GestureRecognizer(() => part()); g.handle({ type: 'down', id: 1, x: 0, y: 0 }); g.handle({ type: 'move', id: 1, x: 20, y: 0 });
  expect(g.handle({ type: 'cancel', id: 1, x: 20, y: 0 })).toEqual([{ type: 'dragCancel', target: part() }]);
});
it('[AG-01] handles of the selected part win over the part itself', () => {
  const c = course([fixed('rect', 4.5, 10, 2, 0.4, 0, 'p')]); const v = { cx: 4.5, cy: 10, zoom: 1 }; const vp = { width: 844, height: 390 };
  const h = handlePositions(findPart(c, 'p')!, v, vp);
  expect(hitTestEditor(c, { kind: 'part', partId: 'p' }, v, vp, { x: h.rotate.x + 20, y: h.rotate.y })).toEqual({ kind: 'handle', handle: 'rotate', partId: 'p' });
  expect(hitTestEditor(c, null, v, vp, { x: h.rotate.x, y: h.rotate.y })).toEqual({ kind: 'empty' });
});
it('[AG-01] a thin domino is hit from 8px away', () => {
  const c = course([free('rect', 4.5, 10, 0.15, 1.2, 0, [], 'd')]); const v = { cx: 4.5, cy: 10, zoom: 1 }; const vp = { width: 844, height: 390 };
  const s = worldToScreen({ x: 4.5 + 0.075, y: 10 }, v, vp);
  expect(hitTestEditor(c, null, v, vp, { x: s.x + 8, y: s.y })).toEqual({ kind: 'part', partId: 'd' });
});
```

- [ ] **Step 2: 失敗を確認する** — Run: `npx vitest run tests/editor/gestures.test.ts` / Expected: FAIL
- [ ] **Step 3: `gestures.ts` を実装する**
- [ ] **Step 4: テストが通ることを確認する** — 同じコマンド / Expected: PASS
- [ ] **Step 5: `npm run trace` → コミット** — `git commit -m "feat(editor): add gesture recognizer and hit testing"`

---

### Task 15: コース作り画面

**Traces:** DES-11, DES-12, REQ-EDT-01, REQ-EDT-02, REQ-EDT-03, REQ-EDT-04, REQ-EDT-05, REQ-EDT-08, REQ-PRT-01, REQ-PRT-11, REQ-CRS-01, REQ-CRS-02, REQ-CRS-04, AG-02

**Files:**
- Create: `src/editor/controller.ts`
- Modify: `src/app/editorScreen.ts`（仮実装を置き換え）, `src/app/style.css`
- Test: `e2e/editor.spec.ts`

**Interfaces:**
- Consumes: `EditorStore`, `GestureRecognizer`, `hitTestEditor`, `Renderer`, `clampView`, `createPart`, `Autosaver`
- Produces:
  - `class EditorController { constructor(canvas: HTMLCanvasElement, tray: HTMLElement, store: EditorStore, renderer: Renderer); readonly view: CameraView; worldToScreen(p: Vec2): Vec2; dispose(): void }`
  - `createEditorScreen(ctx: AppContext, router: Router, courseId: string): Screen`
  - debug（e2e モード）: `setDebug('store', store)`, `setDebug('editor', controller)`
- E2E の約束: トレイのタブは `role=tab`（名前 = COPY）、タイルは `data-testid="tile-<rect|circle|triangle|nail|spring|cannon|fan>"`、左の列のボタンは `aria-label`（もどる / もどす / はしらせる）、コース番号は `data-testid="course-number"`
- 改訂1: 画面は横向き（DES-12: 左の列・中央の canvas・右の列のトレイ）。新規コースのスタートは (80, 3)、ゴールは (80, 21)。テストの世界座標はこれを基準にする

- [ ] **Step 1: 失敗する E2E を書く**（`beforeEach`: DB を消して新規コースを作り、`#/edit/<id>` を開く。`dragTo(page, from, to)` は `page.mouse` の down → 10段階 move → up。世界座標 → 画面座標は `page.evaluate(([x, y]) => window.__mr.editor.worldToScreen({ x, y }), [x, y])` に canvas の位置を足す）

```ts
test('[REQ-EDT-01] the left column shows back, the course number, undo and run', async ({ page }) => {
  const canvas = (await page.locator('canvas').boundingBox())!;
  for (const n of ['もどる', 'もどす', 'はしらせる']) {
    const b = (await page.getByRole('button', { name: n }).boundingBox())!; expect(b.x + b.width).toBeLessThanOrEqual(canvas.x + 1);
  }
  await expect(page.getByTestId('course-number')).toHaveText('1');
});
test('[REQ-EDT-02] each tray tab shows its parts', async ({ page }) => {
  await page.getByRole('tab', { name: 'うごく' }).click(); const canvas = (await page.locator('canvas').boundingBox())!;
  for (const t of ['rect', 'circle', 'triangle', 'nail']) {
    await expect(page.getByTestId(`tile-${t}`)).toBeVisible(); expect((await page.getByTestId(`tile-${t}`).boundingBox())!.x).toBeGreaterThanOrEqual(canvas.x + canvas.width - 1);
  }
  await page.getByRole('tab', { name: 'ちから' }).click();
  for (const t of ['spring', 'cannon', 'fan']) await expect(page.getByTestId(`tile-${t}`)).toBeVisible();
});
test('[REQ-EDT-02][REQ-PRT-01] dragging a tile onto the course adds a part of that group', async ({ page }) => {
  await page.getByRole('tab', { name: 'うごく' }).click();
  await dragTo(page, await center(page.getByTestId('tile-rect')), await worldPoint(page, 80, 8));
  const parts = await page.evaluate(() => window.__mr.store.course.parts.filter((p: any) => p.kind === 'shape'));
  expect(parts).toHaveLength(1); expect(parts[0].mobility).toBe('free');
});
test('[REQ-EDT-03][REQ-PRT-11] tap selects, drag moves, corner resizes, rotate turns, trash deletes', async ({ page }) => {
  // 固定のしかくを (80, 8) に置いた状態から、各操作のあと store の該当値が変わることを確かめる
  // 移動: x が変わる / se を右下へ: w と h が両方増える / rotate を円弧に沿って: angle ≠ 0 / trash: 部品が消える
});
test('[REQ-EDT-04] undo reverts the last change', async ({ page }) => { /* 1つ置く → もどす → shape 部品 0 */ });
test('[REQ-EDT-05][REQ-EDT-08][AG-02] a free part placed in mid-air stays put and gets a warning ghost', async ({ page }) => {
  // うごく しかく を (80, 8) に置く → 1秒待つ → store の姿勢は置いたまま、store.ghosts に1件、画面に ⚠ が描かれている（スクリーンショットを目で確認）
});
test('[REQ-CRS-02] the view scrolls one screen beyond the parts but no further, and the area grows when a part is placed near its edge', async ({ page }) => {
  // 何もない所を左へ何度も大きくドラッグ → editor.view の右端（cx + 見える幅/2）が explorableBounds の maxX で止まる
  // → 右端の近くに固定のしかくを置く → 同じドラッグで右端がさらに先まで行ける
});
test('[REQ-CRS-01] scrolling empty space moves the view horizontally and vertically', async ({ page }) => { /* 何もない所を斜めにドラッグ → editor.view の cx と cy が両方変わる */ });
test('[REQ-CRS-04] edits survive a reload, and are saved at once when the app is hidden', async ({ page }) => {
  // 1つ置く → document.dispatchEvent(visibilitychange, hidden 扱い) 直後に IndexedDB のコースに部品がある → 再読込しても部品がある
});
```

各テスト本文は、コメントに書いた操作と期待値をそのまま実装する（値は store / editor から `page.evaluate` で読む）。

- [ ] **Step 2: 失敗を確認する** — Run: `npx playwright test e2e/editor.spec.ts` / Expected: FAIL
- [ ] **Step 3: `EditorController` と `createEditorScreen` を実装する**（DES-11・12。ドラッグ中は `preview` だけ描き、dragEnd で `store.apply`。拒否されたら `preview.rejected = true` で 300ms 揺らして元へ。「はしらせる」で自動保存を flush して `#/race/<id>` へ）
- [ ] **Step 4: E2E が通ることを確認する** — 同じコマンド / Expected: PASS（両 project）
- [ ] **Step 5: 見た目を確認する** — Playwright で iPhone 14 Pro 横向きのスクリーンショットを撮り、見本 A（DES-12 のとおり左右の列に組み替えたもの）と並べて、部品・トレイ・選択枠・⚠・背景の模様が描けていることを目で確かめる
- [ ] **Step 6: `npm run trace` → コミット** — `git commit -m "feat(editor): add course editor screen"`

---

### Task 16: レース画面と結果

**Traces:** DES-12, DES-14, REQ-RAC-04, REQ-RAC-05, REQ-RAC-07, REQ-RAC-08, REQ-RAC-09, REQ-RAC-11, REQ-PHY-05, REQ-GEN-01, REQ-ENV-04

**Files:**
- Create: `src/race/loop.ts`, `src/app/raceScreen.ts`, `src/app/resultOverlay.ts`
- Modify: `src/app/style.css`
- Test: `tests/race/loop.test.ts`, `e2e/race.spec.ts`

**Interfaces:**
- Consumes: `RaceSim`, `RaceCamera`, `Renderer`, `mulberry32`
- Produces:
  - `stepsForFrame(acc: number, frameDt: number): { steps: number; acc: number }`
  - `interpolateMarbles(prev: MarbleView[], curr: MarbleView[], alpha: number): MarbleDraw[]`（位置は線形、角度は近い向きへ。alpha = `acc / FIXED_DT`。改訂1）
  - `class TrailBuffer { constructor(frames?: number, minSpeed?: number); push(index: number, p: Vec2, dt: number): void; get(index: number): Vec2[] }`（既定 `TRAIL_FRAMES`, `TRAIL_MIN_SPEED`。前回からの速さが minSpeed 以下なら残像を空にする。改訂1）
  - `createRaceScreen(ctx: AppContext, router: Router, courseId: string): Screen`
  - `showResult(root: HTMLElement, entries: RaceResultEntry[], handlers: { again(): void; edit(): void }): () => void`
  - debug（e2e モード）: `setDebug('race', sim)`, `setDebug('raceCamera', camera)`
- E2E の約束: ゴール順の丸は `data-testid="finish-dot"`（`data-color`）、結果の行は `data-testid="result-row"`（`data-status`）、ボタンは COPY の名前

- [ ] **Step 1: 失敗するテストを書く**

```ts
// tests/race/loop.test.ts
it('[REQ-ENV-04] a long frame gap runs at most 8 steps and drops the rest', () => {
  expect(stepsForFrame(0, 5)).toEqual({ steps: 8, acc: 0 });
});
it('a normal frame runs whole steps and carries the remainder', () => {
  const a = stepsForFrame(0, 1 / 60); expect(a.steps).toBe(2); expect(a.acc).toBeCloseTo(0, 6);
  const b = stepsForFrame(0.004, 1 / 120); expect(b.steps).toBe(1); expect(b.acc).toBeCloseTo(0.004, 6);
});
it('[REQ-RAC-11] marbles are drawn between the last two physics states', () => {
  const a = { index: 0, color: '#e53935', x: 0, y: 0, angle: 0, vx: 0, vy: 0, status: 'running' as const, rank: null };
  expect(interpolateMarbles([a], [{ ...a, x: 2, y: 4, angle: 1 }], 0.25)[0]).toMatchObject({ x: 0.5, y: 1, angle: 0.25, color: '#e53935' });
});
it('[REQ-RAC-11] a fast marble leaves a trail of at most 8 positions; a slow one leaves none', () => {
  const t = new TrailBuffer(TRAIL_FRAMES, TRAIL_MIN_SPEED);
  for (let i = 0; i < 12; i++) t.push(0, { x: i * 0.2, y: 0 }, 1 / 60); expect(t.get(0)).toHaveLength(8); // 12 u/s
  for (let i = 0; i < 3; i++) t.push(1, { x: i * 0.01, y: 0 }, 1 / 60); expect(t.get(1)).toEqual([]); // 0.6 u/s
});
// e2e/race.spec.ts（コースは page.evaluate で repo に直接入れる。どれも createCourse のスタート (80, 3) を基準にする: quickCourse = ゴールをスタート直下 y=6 幅 9 に置いたもの、stuckCourse = スタート直下 y=5 に幅 9 の床、ゴールは y=30）
test('[REQ-RAC-05][REQ-RAC-08] finished marbles appear in order, then the result shows all eight', async ({ page }) => {
  await openRace(page, quickCourse); await expect(page.getByTestId('finish-dot')).toHaveCount(8, { timeout: 10_000 });
  await expect(page.getByTestId('result-row')).toHaveCount(8); await expect(page.getByRole('button', { name: 'もういっかい' })).toBeVisible();
});
test('[REQ-RAC-08][REQ-PHY-05] もういっかい restarts the race on the same course', async ({ page }) => {
  // 結果 → もういっかい → finish-dot が 0 に戻り、再び 8 になる。URL は同じ race のまま
});
test('[REQ-RAC-07] おわり ends the race at once and running marbles are unranked', async ({ page }) => {
  await openRace(page, stuckCourse); await page.getByRole('button', { name: 'おわり' }).click();
  await expect(page.locator('[data-testid=result-row][data-status=unranked]')).toHaveCount(8);
});
test('[REQ-RAC-09] going back to edit keeps parts where they were placed', async ({ page }) => {
  // 床の上の傾いたドミノ入りコースでレース → おわり → なおす → store のドミノの姿勢がレース前と同じ
});
test('[REQ-GEN-01] tapping a part during the race does nothing to the course', async ({ page }) => {
  // レース中に部品の位置をタップ → 選択枠が出ない、repo のコースが変わらない
});
test('[REQ-RAC-04] dragging during the race switches the camera to manual', async ({ page }) => {
  // canvas 上をドラッグ → window.__mr.raceCamera.mode === 'manual'
});
```

- [ ] **Step 2: 失敗を確認する** — Run: `npx vitest run tests/race/loop.test.ts && npx playwright test e2e/race.spec.ts` / Expected: FAIL
- [ ] **Step 3: `loop.ts`、`raceScreen.ts`、`resultOverlay.ts` を実装する**（DES-14。RaceSim の種は `Date.now()`。canvas のポインター入力はカメラ操作にだけ使う。改訂1: 横向きで「おわり」は左上、ゴール順の丸は上辺。ステップ前の `sim.marbles()` を覚えて `interpolateMarbles` で描き、`TrailBuffer` の残像を `MarbleDraw.trail` に渡す。カメラは `new RaceCamera(vp, explorableBounds(course), …)` で、frame の vx・vy は `MarbleView` から取る）
- [ ] **Step 4: テストが通ることを確認する** — 同じコマンド / Expected: PASS（両 project）
- [ ] **Step 5: 見た目を確認する** — レース中と結果画面のスクリーンショットを目で確かめる
- [ ] **Step 6: `npm run trace` → コミット** — `git commit -m "feat(race): add race screen and result overlay"`

---

### Task 17: 音

**Traces:** DES-16, REQ-RAC-10

**Files:**
- Create: `src/audio/sound.ts`
- Modify: `src/app/main.ts`（`AppContext.sound`）, `src/app/editorScreen.ts`（「はしらせる」で `unlock()`）, `src/app/raceScreen.ts`（hit → `hit(speed)`、最初の finish → `fanfare()`、以降 → `chime()`）
- Test: `tests/audio/sound.test.ts`

**Interfaces:**
- Produces: `hitVolume(speed: number): number`、`class RateLimiter { constructor(minIntervalMs: number, maxPerSecond: number); allow(key: number, nowMs: number): boolean }`、`class SoundPlayer { unlock(): void; hit(marble: number, speed: number): void; chime(): void; fanfare(): void }`、`AppContext` に `sound: SoundPlayer`

- [ ] **Step 1: 失敗するテストを書く**

```ts
it('[REQ-RAC-10] hit volume grows with speed between 0.05 and 0.6', () => {
  expect(hitVolume(0)).toBe(0.05); expect(hitVolume(5)).toBeCloseTo(0.3); expect(hitVolume(100)).toBe(0.6);
});
it('[REQ-RAC-10] at most one hit per marble per 80 ms and 12 hits per second overall', () => {
  const r = new RateLimiter(80, 12);
  expect(r.allow(0, 0)).toBe(true); expect(r.allow(0, 50)).toBe(false); expect(r.allow(0, 80)).toBe(true);
  let n = 0; for (let i = 0; i < 20; i++) if (r.allow(i + 1, 100 + i)) n++; expect(n).toBe(10); // 1秒の窓で 0 と 80 を含め 12 回
});
```

- [ ] **Step 2: 失敗を確認する** — Run: `npx vitest run tests/audio/sound.test.ts` / Expected: FAIL
- [ ] **Step 3: `sound.ts` を実装して画面につなぐ**（DES-16。`hitVolume = clamp(0.05 + speed × 0.05, 0.05, 0.6)`）
- [ ] **Step 4: テストが通ることを確認する** — 同じコマンド、および `npx playwright test` が引き続き通る / Expected: PASS
- [ ] **Step 5: `npm run trace` → コミット** — `git commit -m "feat(audio): add hit sounds and goal fanfare"`

---

### Task 18: PWA とオフライン

**Traces:** DES-18, REQ-TEC-02, REQ-TEC-04, REQ-ENV-03

**Files:**
- Create: `public/icon.svg`, `pwa-assets.config.ts`, `src/app/pwa.ts`, `e2e/pwa.spec.ts`
- Modify: `vite.config.ts`, `index.html`, `src/app/main.ts`

**Interfaces:**
- Produces: `registerPwa(): void`、`requestPersistentStorage(): Promise<boolean>`

- [ ] **Step 1: 失敗する E2E を書く**

```ts
test('[REQ-TEC-04] the manifest is served for a landscape standalone app', async ({ page, request }) => {
  await page.goto('./'); const href = await page.locator('link[rel=manifest]').getAttribute('href');
  const m = await (await request.get(new URL(href!, page.url()).toString())).json();
  expect(m).toMatchObject({ name: 'まーぶるらん', short_name: 'まーぶるらん', display: 'standalone', orientation: 'landscape' });
  expect(m.icons.map((i: any) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
});
test('[REQ-TEC-02][REQ-TEC-04] the app starts offline after the first visit', async ({ page, context, browserName }) => {
  test.skip(browserName === 'webkit', 'Playwright の WebKit は Service Worker のオフライン再現が不安定。実機は MC-06 で確認');
  await page.goto('./'); await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true); await page.reload(); await expect(page.getByRole('button', { name: 'あたらしく つくる' })).toBeVisible();
});
test('[REQ-ENV-03] the core flow works on both iPhone and Android emulation', async ({ page }) => {
  await page.goto('./'); await page.getByRole('button', { name: 'あたらしく つくる' }).click();
  await page.getByRole('button', { name: 'はしらせる' }).click(); await page.getByRole('button', { name: 'おわり' }).click();
  await expect(page.getByTestId('result-row')).toHaveCount(8);
});
```

- [ ] **Step 2: 失敗を確認する** — Run: `npx playwright test e2e/pwa.spec.ts` / Expected: FAIL
- [ ] **Step 3: PWA を設定する**（DES-18。`VitePWA({ registerType: 'autoUpdate', workbox: { globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'], maximumFileSizeToCacheInBytes: 5_000_000 }, manifest: {...} })`。アイコンは `npx pwa-assets-generator` で `public/` に生成してコミット。`main.ts` で `registerPwa()` と `requestPersistentStorage()`）
- [ ] **Step 4: テストが通ることを確認する** — Run: `npx playwright test` / Expected: PASS（offline は android project のみ実行）
- [ ] **Step 5: `npm run trace` → コミット** — `git commit -m "feat(pwa): make the app installable and offline"`

---

### Task 19: GitHub Pages への配信

**Traces:** DES-19, REQ-TEC-05

**Files:**
- Create: `.github/workflows/deploy.yml`

- [ ] **Step 1: ワークフローを書く**

main への push と手動実行で動く。jobs: `build`（`actions/checkout` → `actions/setup-node`（Node 20, npm cache）→ `npm ci` → `npm run check` → `npm run build` → `actions/upload-pages-artifact`（`dist`））→ `deploy`（`actions/deploy-pages`、`permissions: pages: write, id-token: write`、`environment: github-pages`）。

- [ ] **Step 2: 依頼者に確認する（実行者は止まって聞く）**

「GitHub に `marblerun-factory` リポジトリを作って push する。無料プランで Pages を使うにはリポジトリを公開にする必要がある。公開で作ってよいか」。了承を得てから次へ。

- [ ] **Step 3: リポジトリを作って push し、Pages を有効にする**

`gh repo create marblerun-factory --public --source . --push`、`gh api -X POST repos/{owner}/marblerun-factory/pages -f build_type=workflow`。

- [ ] **Step 4: 配信を確認する**

Run: `gh run watch` のあと `curl -sI https://<owner>.github.io/marblerun-factory/ | head -1`
Expected: `HTTP/2 200`。URL を `docs/superpowers/manual-checks.md` の MC-05 に書く。

- [ ] **Step 5: `npm run trace` → コミットして push** — `git commit -m "ci: deploy to GitHub Pages"` → `git push`

---

### Task 20: 最終トレーサビリティと手動確認

**Traces:** DES-20, REQ-ENV-02, REQ-ENV-03, REQ-ENV-04, REQ-TEC-01, REQ-TEC-03, REQ-TEC-05, REQ-TEC-06, REQ-TEC-08, REQ-TEC-09, REQ-RAC-10, REQ-PHY-01, AG-01, AG-04

**Files:**
- Modify: `package.json`（`check` の trace を `node scripts/trace.mjs --strict` に）, `docs/superpowers/manual-checks.md`（結果の記入）, `docs/superpowers/traceability.md`（生成物）

- [ ] **Step 1: 厳格モードで抜けがないことを確認する**

Run: `node scripts/trace.mjs --strict`
Expected: `gaps: 0`、exit 0。抜けがあれば、該当タスクにテストを足すか `manual-checks.md` に確認項目を足して解消する（要件を消して解消しない）

- [ ] **Step 2: `check` を厳格モードにする** — `package.json` を変更し、Run: `npm run check` / Expected: 型・単体テスト・trace すべて成功

- [ ] **Step 3: 手動確認を依頼者と行う**

`manual-checks.md` の MC-01〜MC-14 を、配信した URL と iPhone 14 Pro 実機で依頼者と確認する。MC-03 は子どもに触ってもらう。結果を各行に書く。不合格の項目は新しい作業として切り出す

- [ ] **Step 4: コミットして push** — `git commit -m "chore: enforce strict traceability and record manual checks"` → `git push`

---

## 改訂2（2026-12-13）: 大砲のため・動画記録

仕様書 10章 改訂2（REQ-PRT-07 の変更、REQ-EDT-09・REQ-RAC-12〜14 の追加）と、技術設計 DES-06・07・08・12・14・15・16 の「改訂2」の記述を実装する。DES-21（動画記録）は Task 22 が技術設計に書き足す（モジュールのファイルを作るタスクと同時に足さないと `trace --strict` が「ファイルがない」で落ちるため）。

### 改訂2の追加の制約

- 上の Global Constraints はすべてそのまま有効。新しいパッケージは足さない（MediaRecorder・captureStream・Web Share はブラウザの機能）
- `COPY` に追加（そのまま使う）: video「どうが」, saveVideo「どうがを ほぞん」
- `config.ts` に追加する定数（この値を使う）:
  - `CANNON_INTAKE_MARGIN = 0.25`（取り込みの箱が筒からはみ出す幅。MARBLE_RADIUS 0.22 より大きく、CANNON_EXIT_GAP 0.3 より小さい）
  - `CANNON_CHARGE_SECONDS = 0.5`
  - `LOOK.cannon` に `shake: 0.04`（震えの最大の振れ幅 u）, `shakeHz: 14`
  - `COUNTDOWN = { digits: 3, digitSeconds: 1, popSeconds: 0.15, startScale: 0.3, peakScale: 1.25, endScale: 0.8, sizeRatio: 0.5 }`
  - `RECORD_TAIL_SECONDS = 2`
  - `VIDEO.maxSeconds = 600`（記録の上限。止めていない間のフレームの時間で数え、達したら止めて動画は残す。依頼者の決定 2026-12-13）
  - `CANNON_PATH = { seconds: 4, sampleSteps: 4, alpha: 0.25 }`
  - `VIDEO = { height: 720, fps: 30, bitsPerSecond: 4_000_000, timesliceMs: 1000, aspectTolerance: 0.05, maxSeconds: 600 }`
- 動画の形式の候補（この順に `MediaRecorder.isTypeSupported` で選ぶ）: `video/mp4;codecs=avc1.42E01E,mp4a.40.2`, `video/mp4`, `video/webm;codecs=vp9,opus`, `video/webm;codecs=vp8,opus`, `video/webm`
- 動画のファイル名: `marblerun-YYYYMMDD-HHMMSS.<mp4|webm>`（端末の現地時刻）
- 「どうが」の設定は `localStorage` のキー `marblerun:recordVideo` に `'1'` / `'0'`。読めない・書けない環境では OFF 扱いで、例外を投げない

### 改訂2の Review Focus

- 大砲に玉が続けて入る・ためている間に別の玉が当たる: それぞれ自分が入ってから 60 ステップ後に、入った順に出る → Task 21 のテスト
- 撃ち出した直後の玉: 取り込みの箱の外に出し、0.25 秒は同じ大砲に戻らない（無限に吸い込み続けない）→ Task 21 のテスト
- 大砲の通り道が実際の玉とずれる: 部品のない所では、撃った玉は遅い軌跡と速い軌跡の間を通る → Task 21b の、本物の物理ワールドで撃った玉と比べるテスト
- 動画を記録できない端末（MediaRecorder や captureStream がない、使える形式がない）: 「どうが」ボタンが出ず、今までどおりすぐ走る → Task 22 の `canRecord` テストと Task 23 の DOM テスト
- 記録中に縦向き・「もういっかい」・「なおす」: 縦向きの間は記録と残り時間が止まり、横に戻ると続く。もういっかい・なおすでは記録を止めて捨て、もういっかいは新しく記録し直す → Task 22 の `RaceRecorder` テストと Task 23 の DOM テスト
- 共有の画面でキャンセル: 何も起きず、もう一度「どうがを ほぞん」を押せる。共有に失敗したらダウンロードする → Task 22 の `saveVideo` テスト

---

### Task 21: 大砲の取り込み（筒全体）とため

**Traces:** DES-06, DES-07, DES-15, REQ-PRT-07

**Files:**
- Modify: `src/config.ts`, `src/physics/forces.ts`, `src/physics/world.ts`, `src/sim/raceSim.ts`, `src/race/loop.ts`, `src/render/renderer.ts`, `src/app/raceScreen.ts`
- Test: `tests/physics/forces.test.ts`, `tests/sim/raceSim.test.ts`, `tests/race/loop.test.ts`, `tests/render/cannon.test.ts`（既存の大砲のテストは、取り込みの箱とためを前提に直す）

**Interfaces:**
- Consumes: DES-06（改訂2）の取り込み・ため・発射の規則、既存の `ForceSystem`・`PhysicsWorld`・`RaceSim`・`Renderer`
- Produces:
  - `forceSensorBox(part)` の cannon は `{ x: 0, y: 0, hx: w/2 + CANNON_INTAKE_MARGIN, hy: h/2 + CANNON_INTAKE_MARGIN }`
  - `ForceSystem.held(): { handle: number; cannonId: string; progress: number }[]`（ためている剛体。progress は 0〜1 = 経過ステップ / ためのステップ数。取り込んだ順）
  - `PhysicsWorld.held(): { cannons: Map<string, number>; marbles: Set<number>; parts: Set<string> }`（cannons は大砲の id → ためている物体のうち最も古いものの progress）
  - `MarbleView.inCannon: boolean`、`RaceSim.held()`（`PhysicsWorld.held()` をそのまま返す）
  - `MarbleDraw.hidden?: boolean`、`Scene.hidden?: Set<string>`（描かない部品）、`Scene.charging?: Map<string, number>`（大砲の id → progress）
  - `cannonShake(progress: number, seconds: number): number`（`src/render/renderer.ts` から export。大砲を筒の向きにずらす量 u。`LOOK.cannon.shake × progress × sin(2π × shakeHz × seconds)`）

- [ ] **Step 1: 失敗するテストを書く**（`tests/physics/forces.test.ts` ほか）

```ts
it('[REQ-PRT-07] the cannon intake box wraps the whole tube, and the muzzle exit lies outside it', () => {
  const c = createPart('cannon', { x: 0, y: 0 }); // 1.2 × 0.5
  expect(forceSensorBox(c)).toEqual({ x: 0, y: 0, hx: 0.6 + CANNON_INTAKE_MARGIN, hy: 0.25 + CANNON_INTAKE_MARGIN });
  expect(c.w / 2 + CANNON_EXIT_GAP).toBeGreaterThan(forceSensorBox(c).hx);
});
it('[REQ-PRT-07] a marble touching the top, bottom, back or front of the tube is taken in and parked at its centre', ...);
// マーブルの中心を筒の各面から MARBLE_RADIUS 離れた位置に置いて 1 ステップ → world.held().marbles に入り、marble(i) の位置が筒の中心、速度 0
it('[REQ-PRT-07] a marble farther than the margin is not taken in', ...);
// 筒の下面から MARBLE_RADIUS + 0.3 の位置（重力で筒から離れる側）→ 取り込まれない
it('[REQ-PRT-07] a taken-in marble fires exactly CANNON_CHARGE_SECONDS later from the muzzle at the shot speed', ...);
// 取り込んだステップを 0 として 59 ステップ目までは launch なし・held、60 ステップ目に launch 1 件、位置は砲口の先、速さは CANNON_SPEED（rng なし）
it('[REQ-PRT-07] a marble just fired is not taken back in', ...);
// 発射後 CANNON_COOLDOWN 秒の間に、同じ大砲の launch がもう出ない
it('[REQ-PRT-07] marbles taken in at different steps fire in that order, each a full charge after its own intake', ...);
it('[REQ-PRT-07] held() reports each cannon\'s charge progress', ...); // 30 ステップ後に 0.5
it('[REQ-PRT-07] a held marble stays running in the race, hidden, at the cannon centre', ...); // tests/sim/raceSim.test.ts: inCannon true、launch イベントは発射のステップに出る
it('[REQ-PRT-07] interpolated marbles carry hidden while in a cannon', ...); // tests/race/loop.test.ts
it('[REQ-PRT-07] the charging cannon shakes more as the charge builds and not at all before', ...);
// tests/render/cannon.test.ts: cannonShake(0, t) === 0、|cannonShake(p, t)| ≤ LOOK.cannon.shake × p、p=1 で 0 でない値が出る
it('[REQ-PRT-07] hidden marbles and hidden parts are not drawn', ...); // recordingContext で、隠したマーブル・部品の描画呼び出しが減る
```

- [ ] **Step 2: 失敗を確認** — Run: `npx vitest run tests/physics/forces.test.ts tests/sim/raceSim.test.ts tests/race/loop.test.ts tests/render/cannon.test.ts` / Expected: 新しいテストが FAIL

- [ ] **Step 3: 実装する**
  - `ForceSystem`: `beforeStep()` の大砲の処理を「期限の来たためを取り込んだ順に撃つ → 新しく取り込む」の順にする。取り込みは 中心が箱の中・外接半径 ≤ CANNON_MAX_RADIUS・くぎなし・ためていない・同じ大砲の間隔が明けている 物体だけ。取り込んだら `setEnabled(false)`、筒の中心（世界座標）へ移し、速度・角速度 0。撃つときは `setEnabled(true)`、砲口の先へ移し、`cannonShotSpeed(this.rng)` の速さで砲口方向へ、角速度 0、間隔（CANNON_COOLDOWN）はこの時から数え、launch を積む。`forget(body)` はためも捨てる
  - `PhysicsWorld.held()`、`RaceSim.marbles()` の `inCannon`、`RaceSim.held()`、`interpolateMarbles` の `hidden`
  - `Renderer`: `hidden` のマーブル・部品は描かない。`charging` の大砲は `cannonShake(progress, progress × CANNON_CHARGE_SECONDS)` だけ筒の向きにずらして描く
  - `raceScreen`: `sim.held()` から `Scene.hidden`（ためている自由部品）と `Scene.charging` を渡す。隠れているマーブルの残像は消す

- [ ] **Step 4: 通ることを確認** — Run: `npm run check` / Expected: 型・単体テスト・trace（gaps 0）すべて成功。`npx playwright test` も全て成功

- [ ] **Step 5: コミット** — `git commit -m "feat(physics): take marbles in anywhere on the cannon and fire after a 0.5 s charge"`

---

### Task 21b: 大砲の玉の通り道（ゴースト）

**Traces:** DES-08, DES-15, REQ-EDT-09

**Files:**
- Modify: `src/config.ts`, `src/sim/ghosts.ts`, `src/render/renderer.ts`, `src/editor/controller.ts`
- Test: `tests/sim/ghosts.test.ts`, 描画のテスト（`tests/render/` の該当ファイル）

**Interfaces:**
- Consumes: `cannonMuzzlePoint(part)`（`src/physics/forces.ts`）、`CANNON_SPEED`・`CANNON_SPEED_JITTER`・`GRAVITY`・`FIXED_DT`・`MARBLE_OUT_MARGIN`、`courseBottom(course)`、Task 21 までの `Scene`
- Produces:
  - `cannonPath(part: ForcePart, course: Course): { slow: Vec2[]; fast: Vec2[] }`（`src/sim/ghosts.ts`。どちらも最初の点は砲口の先）
  - `Scene.cannonPaths?: boolean`（true ならコースの大砲（`removed` のものを除き、`preview` が大砲ならそれを足す）の通り道を描く）。`cannonPathsFor(scene: Scene): { slow: Vec2[]; fast: Vec2[] }[]`（`src/render/renderer.ts` から export。描く通り道の一覧）
  - コース作り（`controller.ts` の `draw`）は `cannonPaths: true` を渡す。レースは渡さない

- [ ] **Step 1: 失敗するテストを書く**

```ts
// tests/sim/ghosts.test.ts
it('[REQ-EDT-09] the cannon path starts at the muzzle exit and leaves along the barrel', ...);
// slow[0] と fast[0] が cannonMuzzlePoint(part)。2 点目への向きが砲口の向き（重力の分だけ下へ曲がる以外は）
it('[REQ-EDT-09] the slow and fast edges match a marble fired at the slowest and fastest race speeds', ...);
// 部品のない世界で、addMarble(0, 砲口の先, 砲口方向 × CANNON_SPEED × (1 ∓ CANNON_SPEED_JITTER)) を CANNON_PATH.sampleSteps ずつ進め、
// 各点が slow / fast の同じ番号の点と 1e-3 以内で一致する（壁・落下の線に届く前の区間）
it('[REQ-EDT-09] a level cannon\'s fast edge lands farther than its slow edge', ...);
it('[REQ-EDT-09] the path passes through parts and stops at the walls, the fall line, or after CANNON_PATH.seconds', ...);
// 軌跡の上に固定の板を置いても点は変わらない / 最後の点で x ≤ 0 か x ≥ 幅、または y > courseBottom + MARBLE_OUT_MARGIN、または点の数が seconds / FIXED_DT / sampleSteps + 1 以下

// 描画のテスト
it('[REQ-EDT-09] the editor shows one band per cannon and follows a dragged cannon', ...);
// cannonPathsFor: 大砲 2 つ → 2 本。removed に入れた大砲は外れ、preview の大砲の砲口から始まる 1 本が入る。cannonPaths が false なら 0 本
it('[REQ-EDT-09] a band is drawn as a filled strip between its edges', ...); // recordingContext で、cannonPaths: true のとき fill と stroke の呼び出しが増える
```

- [ ] **Step 2: 失敗を確認** — Run: `npx vitest run tests/sim/ghosts.test.ts tests/render` / Expected: 新しいテストが FAIL

- [ ] **Step 3: 実装する** — DES-08・DES-15（改訂2）のとおり。積分は物理と同じ順（v を先に、x を後に更新）。帯は「遅い軌跡 → 速い軌跡を逆順」の多角形を塗り、両端の軌跡を `lineWidth = 2 × MARBLE_RADIUS`（世界 → 画面の倍率をかける）、丸い端・丸い角でなぞる

- [ ] **Step 4: 通ることを確認** — Run: `npm run check` / Expected: すべて成功、trace の gaps 0。`npx playwright test` も成功

- [ ] **Step 5: コミット** — `git commit -m "feat(editor): show each cannon's shot path as a band covering the race's speed spread"`

---

### Task 22: 動画記録の部品（カウントダウン・動画の絵・記録・保存・設定・音）

**Traces:** DES-21, DES-15, DES-16, REQ-RAC-12, REQ-RAC-13, REQ-RAC-14

**Files:**
- Create: `src/race/countdown.ts`, `src/render/videoFrame.ts`, `src/race/recorder.ts`, `src/app/saveVideo.ts`, `src/storage/prefs.ts`
- Modify: `src/config.ts`, `src/app/copy.ts`, `src/render/renderer.ts`, `src/audio/sound.ts`, `docs/superpowers/design/2026-12-12-marblerun-factory-technical-design.md`（DES-20 の後ろに下の DES-21 をそのまま足す）
- Test: `tests/race/countdown.test.ts`, `tests/render/videoFrame.test.ts`, `tests/race/recorder.test.ts`, `tests/app/saveVideo.test.ts`, `tests/storage/prefs.test.ts`, `tests/audio/sound.test.ts`, `tests/app/copy.test.ts`, 描画のテスト（カウントダウン）

技術設計に足す DES-21（この文面のまま）:

```markdown
### DES-21 動画記録

- 要件: REQ-RAC-12, REQ-RAC-13, REQ-RAC-14
- モジュール: `src/race/countdown.ts`, `src/render/videoFrame.ts`, `src/race/recorder.ts`, `src/app/saveVideo.ts`, `src/storage/prefs.ts`

- カウントダウン（REQ-RAC-12）: `countdownFrame(経過秒)` が 3, 2, 1 の数字と拡大率・透明度を返す。数字ごとに 1 秒。最初の 0.15 秒で拡大率 0.3 → 1.25 へ素早く大きくなり（透明度 1）、残りで 1.25 → 0.8 へ縮みながら透明度 1 → 0 へ消える。3 秒で終わり（null）
- 動画の絵（REQ-RAC-13）: 記録用の canvas（高さ 720px、横は画面の縦横比、偶数）に毎フレーム、レースの canvas を縮小して写し、上辺にゴールした順の色の丸、結果を出した後は暗い幕と結果（「けっか」と順位の色の列）を描く。カウントダウンはレースの canvas に描かれているので、そのまま映る
- 記録（REQ-RAC-13）: 記録用 canvas の `captureStream(30)` に音（DES-16 の `recordingStream()`）を足し、`MediaRecorder`（mp4 を優先、なければ webm。4 Mbps、1 秒ごとにデータを受け取る）で記録する。`stopAfter(秒)` は止めていない間のフレームの時間で数えて止める。`pause()` の間は絵も描かない。`discard()` は止めて捨てる
- 記録できるか（`canRecord()`）: `MediaRecorder` と `HTMLCanvasElement.prototype.captureStream` があり、候補の形式のどれかが使えること
- 保存（REQ-RAC-14）: 指で触る端末（`(pointer: coarse)`）でファイルの共有ができれば共有の画面を開く（iPhone は「ビデオを保存」で写真へ）。キャンセルなら何もしない。それ以外の失敗や、PC（マウス）ではダウンロード（`<a download>`）。ファイル名は `marblerun-YYYYMMDD-HHMMSS.mp4`（または .webm）
- 設定（REQ-RAC-12）: 「どうが」の ON/OFF を `localStorage` に覚える。読めない・書けない環境では OFF
```

**Interfaces:**
- Consumes: `RaceResultEntry`（`src/sim/raceSim.ts`）、`Viewport`（`src/render/view.ts`）、`recordingContext`（`tests/helpers/canvas.ts`）
- Produces（Task 23 が使う）:
  - `countdownFrame(elapsed: number): { digit: number; scale: number; alpha: number } | null`、`countdownSeconds(): number`（= 3）。負の経過は 0 として扱う
  - `Scene.countdown?: { digit: number; scale: number; alpha: number } | null`（Renderer が最後に画面の中央へ描く。大きさは表示の高さ × `COUNTDOWN.sizeRatio` × scale）
  - `drawVideoFrame(ctx: CanvasRenderingContext2D, source: CanvasImageSource, size: { width: number; height: number }, overlay: { finished: string[]; result: RaceResultEntry[] | null }): void`
  - `VIDEO_TYPES: readonly string[]`、`pickVideoType(isTypeSupported: (type: string) => boolean): string | null`、`videoSize(viewport: Viewport): { width: number; height: number }`、`videoFileName(type: string, now: Date): string`、`canRecord(env?: Partial<RecorderEnv>): boolean`
  - `class RaceRecorder { constructor(opts: { size: { width: number; height: number }; paint(ctx: CanvasRenderingContext2D, size: { width: number; height: number }): void; audio: MediaStream | null; env?: Partial<RecorderEnv> }); readonly type: string; readonly done: Promise<Blob | null>; start(): void; pause(): void; resume(): void; stopAfter(seconds: number): void; discard(): void }`
  - `RecorderEnv`（テストで差し替える入口）: `MediaRecorder`、`createCanvas(): HTMLCanvasElement`、`createStream(tracks: MediaStreamTrack[]): MediaStream`、`requestFrame(cb: (now: number) => void): number`、`cancelFrame(id: number): void`。既定はブラウザの本物
  - `saveVideo(blob: Blob, fileName: string, env?: Partial<SaveEnv>): Promise<void>`、`SaveEnv = { coarsePointer: boolean; canShare?(data: ShareData): boolean; share?(data: ShareData): Promise<void>; download(blob: Blob, fileName: string): void }`
  - `loadRecordVideo(storage?: Storage | null): boolean`、`saveRecordVideo(on: boolean, storage?: Storage | null): void`
  - `SoundPlayer.recordingStream(): MediaStream | null`

- [ ] **Step 1: 失敗するテストを書く**

```ts
// tests/race/countdown.test.ts
it('[REQ-RAC-12] counts 3, 2, 1, one per second, then ends', () => {
  expect([0, 0.5, 1, 1.5, 2, 2.99].map((t) => countdownFrame(t)?.digit)).toEqual([3, 3, 2, 2, 1, 1]);
  expect(countdownFrame(3)).toBeNull();
  expect(countdownSeconds()).toBe(3);
});
it('[REQ-RAC-12] each digit pops in fast, then shrinks while fading out', ...);
// u=0: scale = startScale, alpha 1 / u=popSeconds: scale = peakScale, alpha 1 / [0,pop] で scale 単調増加 / pop 以降 scale は endScale へ、alpha は 0 へ単調減少（u=0.999 で alpha ≤ 0.02）

// tests/render/videoFrame.test.ts
it('[REQ-RAC-13] the frame shows the race canvas scaled to the video size', ...); // drawImage(source, 0, 0, w, h)
it('[REQ-RAC-13] finished marbles appear as colored dots in finish order', ...);   // fill() のときの fillStyle の並び（テストの ctx で記録してよい）
it('[REQ-RAC-13] the result shows けっか and one row per entry in order', ...);     // fillText(COPY.result) と順位の数字 '1','2',…
it('[REQ-RAC-13] before the result there is no result panel', ...);

// tests/race/recorder.test.ts（偽の MediaRecorder・canvas・stream・フレームを env で渡す）
it('[REQ-RAC-13] picks mp4 first, then webm, else nothing', ...);
it('[REQ-RAC-13] the video is 720 high, keeps the screen aspect, and has an even width', () => {
  expect(videoSize({ width: 852, height: 393 })).toEqual({ width: 1560, height: 720 });
});
it('[REQ-RAC-14] the file name carries the date, the time and the extension of the type', () => {
  expect(videoFileName('video/mp4;codecs=avc1.42E01E,mp4a.40.2', new Date(2026, 11, 13, 9, 5, 7))).toBe('marblerun-20261213-090507.mp4');
  expect(videoFileName('video/webm', new Date(2026, 11, 13, 9, 5, 7))).toBe('marblerun-20261213-090507.webm');
});
it('[REQ-RAC-13] paints every frame and stops after stopAfter seconds of frame time, giving the recorded video', ...);
it('[REQ-RAC-13] paused time neither paints nor counts toward the tail', ...);
it('[REQ-RAC-13] the sound tracks are recorded with the picture', ...);
it('[REQ-RAC-14] discard stops recording and gives no video', ...);
it('[REQ-RAC-12] cannot record without MediaRecorder, captureStream or a usable type', ...);

// tests/app/saveVideo.test.ts
it('[REQ-RAC-14] on a touch phone that can share files, opens the share sheet with the video', ...);
it('[REQ-RAC-14] cancelling the share sheet does nothing', ...);   // AbortError → download しない
it('[REQ-RAC-14] if sharing fails, downloads instead', ...);
it('[REQ-RAC-14] on a PC, downloads the file under its name', ...);

// tests/storage/prefs.test.ts
it('[REQ-RAC-12] remembers the video switch, off by default', ...);
it('[REQ-RAC-12] a storage that throws counts as off and does not throw', ...);

// tests/audio/sound.test.ts
it('[REQ-RAC-13] recordingStream taps the output after unlock, the same stream every time, null before unlock or without support', ...);

// 描画（カウントダウン）
it('[REQ-RAC-12] the countdown digit is drawn in the middle of the screen', ...); // fillText('3', 幅/2, 高さ/2)、countdown なしなら数字を描かない
```

- [ ] **Step 2: 失敗を確認** — 上のテストファイルを `npx vitest run` / Expected: FAIL

- [ ] **Step 3: 実装する** — Interfaces のとおり。`config.ts` の定数、`COPY` の 2 語と `tests/app/copy.test.ts` の値の確認を足す。技術設計に DES-21 を足す

- [ ] **Step 4: 通ることを確認** — Run: `npm run check` / Expected: すべて成功、trace の gaps 0（DES-21 のモジュールがすべてある）

- [ ] **Step 5: コミット** — `git commit -m "feat(race): add countdown, video frame, recorder, save and the video switch setting"`

---

### Task 23: 動画記録を画面に組み込む

**Traces:** DES-12, DES-14, DES-21, REQ-RAC-12, REQ-RAC-13, REQ-RAC-14

**Files:**
- Modify: `src/app/editorScreen.ts`, `src/app/raceScreen.ts`, `src/app/resultOverlay.ts`, `src/app/style.css`
- Create: `e2e/video.spec.ts`
- Test: `tests/app/editorScreen.dom.test.ts`, `tests/app/raceScreen.dom.test.ts`, `tests/app/resultOverlay.test.ts`

**Interfaces:**
- Consumes: Task 22 の Produces すべて、Task 21 の `Scene.hidden`・`Scene.charging`
- Produces:
  - コース作りの左の列に「● どうが」（`data-testid="video-toggle"`、`aria-pressed`、ON は class `is-on` で赤い ●、OFF は灰色の ○）。▶ はしらせる のすぐ上（列の下寄せの `margin-top: auto` はこのボタンへ移す）。`canRecord()` が false なら作らない
  - `showResult(root, entries, handlers, video?: { ready: Promise<Blob | null>; save(blob: Blob): Promise<void> })`。video があれば「どうがを ほぞん」（`data-testid="save-video"`）を出す。ready が Blob で解決するまで disabled、null なら消す。何回でも押せる（もういっかい・なおすの「1回だけ」の対象にしない）
  - レース画面の進行 `'countdown' | 'running' | 'done'` を e2e ビルドで `setDebug('racePhase', () => phase)` として出す

- [ ] **Step 1: 失敗するテストを書く**

```ts
// tests/app/editorScreen.dom.test.ts（MediaRecorder と captureStream はテストの中で差し替える）
it('[REQ-RAC-12] the video switch toggles, shows its state, and is remembered', ...);
it('[REQ-RAC-12] there is no video switch where recording is not possible', ...);

// tests/app/raceScreen.dom.test.ts
it('[REQ-RAC-12] with the switch on, the race counts down 3 seconds before the marbles move', ...);
// countdown の間は sim.step が呼ばれない（マーブルの位置が変わらない）、3 秒分のフレームの後に running
it('[REQ-RAC-12] with the switch off, the race starts at once with no recording', ...);
it('[REQ-RAC-13] recording starts with the countdown and stops 2 seconds after the result appears', ...);
// 結果は全員の終了から 1.5 秒後のまま。記録の停止は結果から RECORD_TAIL_SECONDS 後。「おわり」でも同じ
it('[REQ-RAC-13] turning the phone upright pauses the recording, and turning back resumes it', ...);
it('[REQ-RAC-14] again or leaving throws the recording away; again starts a new one', ...);

// tests/app/resultOverlay.test.ts
it('[REQ-RAC-14] the save button waits for the video, then saves it each time it is pressed', ...);
it('[REQ-RAC-14] the save button goes away when there is no video', ...);
it('[REQ-RAC-14] without a video there is no save button', ...);
```

`e2e/video.spec.ts`（記録できないブラウザでは「どうが」ボタンが出ないことを確かめて skip する）:

```ts
test('[REQ-RAC-12][REQ-RAC-13][REQ-RAC-14] record a race: switch on, count down, finish, save as a file', ...);
// ボタンを押す → 再読み込みしても ON → はしらせる → racePhase が countdown → running → 「おわり」→ save-video が押せるようになる
// → navigator.canShare を undefined にした状態で押すと download が起き、suggestedFilename が /^marblerun-\d{8}-\d{6}\.(mp4|webm)$/
test('[REQ-RAC-14] on a phone that can share files, saving opens the share sheet with the video', ...);
// addInitScript で navigator.canShare / share を差し替え、share に渡った File の名前と type を確かめる
```

- [ ] **Step 2: 失敗を確認** — Run: `npx vitest run tests/app` / Expected: 新しいテストが FAIL

- [ ] **Step 3: 実装する** — DES-12・DES-14（改訂2）のとおり。記録は `new RaceRecorder({ size: videoSize(画面), paint: (c, size) => drawVideoFrame(c, レースの canvas, size, { finished: ゴールした色の列, result: 結果 or null }), audio: ctx.sound.recordingStream() })`。結果を出したら `stopAfter(RECORD_TAIL_SECONDS)`、保存は `saveVideo(blob, videoFileName(recorder.type, new Date()))`。縦向きで `pause()`、横で `resume()`。もういっかい・なおす・画面を離れるときは `discard()`

- [ ] **Step 4: 通ることを確認** — Run: `npm run check` と `npx playwright test` / Expected: すべて成功（WebKit で記録できない場合の skip は理由つき）

- [ ] **Step 5: コミット** — `git commit -m "feat(race): record the race to a video with a countdown and save it from the result"`。push は全タスクと最終レビューの後にまとめて行う（push で配信される）

---

## 改訂4（2026-12-15）: ホーム画面への追加の案内・全画面・戻る対策

仕様書 8.7（REQ-APP-01〜06）、REQ-ENV-01 の例外、REQ-TEC-09 の更新を実装する。技術設計に DES-22 を Task 24 が足し、Task 25・26 がそのモジュールを書き足す（ファイルを作るタスクと同時に足さないと `trace --strict` が落ちるため）。Task 24 は手動確認 MC-20・MC-21 も足す。これで REQ-APP-01〜06 の全部が設計・タスク・検証でつながり、Task 24 の時点から `npm run check` が通る。

### 改訂4の追加の制約

- 上の Global Constraints はすべてそのまま有効。新しいパッケージは足さない（beforeinstallprompt・Fullscreen API・History API はブラウザの機能）
- 案内（おうちの方向け）の文字は `src/app/guideCopy.ts` の `GUIDE_COPY` に置く。漢字を使ってよい（REQ-APP-04。REQ-ENV-01 の例外）。`GUIDE_COPY` の文字は、案内と一覧の「ホーム画面に追加」ボタンにしか使わない。`COPY` は今までどおりひらがなだけ
- `GUIDE_COPY` の値（そのまま使う）:
  - `openButton`: `ホーム画面に追加`
  - `forParents`: `おうちの方へ`
  - `title`: `ホーム画面に追加すると、全画面で遊べます`
  - `installButton`: `ホーム画面に追加`
  - `installed`: `追加しました。ホーム画面の「まーぶるらん」から開いてください`
  - `androidMenu`: `Chrome の右上の ︙ から「ホーム画面に追加」または「アプリをインストール」を押してください`
  - `iosSteps`: `['共有ボタンを押します（画面の上か下にあります。見当たらなければ「…」を押します）', '「ホーム画面に追加」を押します', '右上の「追加」を押します']`
  - `iosNote`: `ブラウザで作ったコースは、ホーム画面のアプリには移りません`
  - `otherMenu`: `ブラウザのメニューから「ホーム画面に追加」を押してください`
  - `playHere`: `このまま あそぶ`
- マニフェストの `display` は `'standalone'` のまま。`display_override: ['fullscreen', 'standalone']` を足す（Android の Chrome は全画面で開き、iPhone は display_override を読まずに standalone のまま）
- 「戻る」を受け止める履歴の印は `history.state` の `{ marblerunGuard: true }`
- 画面の切り替え（`Router.go`）は履歴を足さず、今の履歴を書き換える（`history.replaceState`）。`hashchange` は、今の画面と違う画面を指したときだけ画面を変える（同じ画面なら何もしない。戻るの受け止めで URL を書き戻したときに、レースをやり直さないため）
- 案内・全画面・戻る対策をどこで動かすかは `src/app/appEnv.ts` の判定だけで決める（将来ストアアプリで包んだら、そこで installed とすれば案内と全画面が止まる。REQ-TEC-03）

### 改訂4の Review Focus

- ホーム画面版（Android の全画面版・iPhone）で開く: 案内も一覧の「ホーム画面に追加」も出ない → Task 24 の `detectAppEnv` / `shouldShowGuide` テスト
- Android で確認を出して「キャンセル」: 案内は開いたまま、メニューから追加する手順の文に替わる（同じ確認は二度出せない）→ Task 24 の案内のテスト
- 起動のすぐ後に Chrome が確認の準備（beforeinstallprompt）を送る: 物理の読み込みを待つ前に受け取っていて、案内のボタンが使える → Task 24 の `captureInstallPrompt` テスト（案内を開く前に届いた準備を使える）と、`main.ts` で最初に呼ぶこと
- 横向きの Safari（見える高さが 330px ほど）で案内を開く: 案内の中だけ縦にスクロールでき、「このまま あそぶ」まで届く → Task 24 の E2E
- 全画面から戻るジェスチャーで抜けた直後: 画面は変わらず、次に触れたとき全画面に戻る → Task 25 のテスト
- レース中の「戻る」: レースも記録もそのまま続き、やり直しにならない → Task 26 の E2E

---

### Task 24: アプリの環境の判定と、ホーム画面に追加の案内

**Traces:** DES-12, DES-22, REQ-APP-01, REQ-APP-02, REQ-APP-03, REQ-APP-04

**Files:**
- Create: `src/app/appEnv.ts`, `src/app/installPrompt.ts`, `src/app/installGuide.ts`, `src/app/guideCopy.ts`, `e2e/fixtures.ts`, `e2e/install.spec.ts`
- Modify: `src/app/main.ts`, `src/app/router.ts`（`AppContext` に1項目）, `src/app/listScreen.ts`, `src/app/style.css`, `e2e/editor.spec.ts`・`e2e/list.spec.ts`・`e2e/pwa.spec.ts`・`e2e/race.spec.ts`・`e2e/video.spec.ts`（import を `./fixtures` に）, 技術設計（DES-22 を足し、DES-12 に案内を書く）, `docs/superpowers/manual-checks.md`（MC-20・MC-21）
- Test: `tests/app/appEnv.test.ts`, `tests/app/installPrompt.test.ts`, `tests/app/installGuide.test.ts`, `tests/app/listScreen.test.ts`

**Interfaces:**
- Produces:
  - `appEnv.ts`: `type Platform = 'ios' | 'android' | 'other'`、`interface AppEnv { platform: Platform; phone: boolean; installed: boolean }`、`interface EnvSource { userAgent: string; maxTouchPoints: number; standalone?: boolean; matchMedia(query: string): { matches: boolean } }`、`detectAppEnv(src?: EnvSource): AppEnv`（既定は本物の navigator と matchMedia）、`shouldShowGuide(env: AppEnv): boolean`
    - platform: UA に `iPhone|iPad|iPod`、または `Macintosh` で `maxTouchPoints > 1` なら `'ios'`。UA に `Android` なら `'android'`。それ以外 `'other'`
    - phone: `(pointer: coarse)`（`saveVideo.ts` と同じ判定）
    - installed: `standalone === true`、または `(display-mode: standalone)`、または `(display-mode: fullscreen)`。起動のときに 1 回だけ判定する（ブラウザの全画面でも `display-mode: fullscreen` になるため、全画面にした後に判定し直さない）
    - `shouldShowGuide` = `phone && !installed`
  - `installPrompt.ts`: `interface InstallPrompt { readonly available: boolean; readonly installed: boolean; prompt(): Promise<'accepted' | 'dismissed' | 'unavailable'>; subscribe(listener: () => void): () => void }`、`captureInstallPrompt(win?: Window): InstallPrompt`
    - `beforeinstallprompt` を `preventDefault()` して取っておく（available = true）。`prompt()` はそれを 1 回だけ使い、`userChoice` の結果を返す。使ったら available = false。`appinstalled` で installed = true。どちらでも subscribe の listener を呼ぶ
  - `installGuide.ts`: `showInstallGuide(parent: HTMLElement, opts: { env: AppEnv; install: InstallPrompt; onPlayHere(): void }): { close(): void }`
    - `role="dialog"`、`aria-modal="true"`、`data-testid="install-guide"`。上に `GUIDE_COPY.forParents` と `GUIDE_COPY.title`
    - android: `install.available` なら `GUIDE_COPY.installButton` のボタン（`data-testid="install-button"`）。押すと `install.prompt()`。accepted か `install.installed` なら、ボタンの代わりに `GUIDE_COPY.installed`。dismissed・unavailable、または初めから available でなければ `GUIDE_COPY.androidMenu`。`install.subscribe` で表示を直す（案内を開いた後に準備が届いたらボタンを出す）
    - ios: `GUIDE_COPY.iosSteps` を番号つきの列（`<ol data-testid="install-steps">`）で。1 番目の前に共有ボタンの絵（四角から上向きの矢印の inline SVG）。下に `GUIDE_COPY.iosNote`（`data-testid="install-note"`）
    - other: `GUIDE_COPY.otherMenu`
    - 下に `GUIDE_COPY.playHere` のボタン。押すと閉じて `onPlayHere()` を呼ぶ
    - 案内の箱は横向きの短い画面に収まらなければ、箱の中だけ縦にスクロールする（`overflow-y: auto; touch-action: pan-y`）。重なりは「よこに してね」（z-index 1000）より下
  - `AppContext` に `installGuide?: () => void`（ブラウザのスマホのときだけ入る。案内を開く）
  - 一覧の見出しに、`ctx.installGuide` があるときだけ `GUIDE_COPY.openButton` のボタン（`data-testid="open-install-guide"`）。押すと `ctx.installGuide()`
  - `main.ts`: 一番最初（`registerPwa()` や `await initPhysics()` より前）に `detectAppEnv()` と `captureInstallPrompt()`。`shouldShowGuide(env)` なら `ctx.installGuide` を入れ、`router.start()` の後で案内を 1 回開く（開くたびに。覚えておかない）。開いている案内があれば、もう一度開かない
  - `e2e/fixtures.ts`: `navigator.standalone` を true にする init script つきの `test` と `expect` を export（ホーム画面版として開くので案内が出ない）。案内を見る `e2e/install.spec.ts` だけは `@playwright/test` から直接 import する

- [ ] **Step 1: 失敗するテストを書く**

```ts
// tests/app/appEnv.test.ts（EnvSource をテストの中で作る）
it('[REQ-APP-01] a phone browser gets the guide; the home screen app and a PC do not', ...);
// iPhone Safari（coarse, standalone false）→ { platform:'ios', phone:true, installed:false } で shouldShowGuide true
// iPhone ホーム画面版（standalone true）、Android 全画面版（display-mode: fullscreen）、Android standalone → installed true で false
// PC（fine pointer, Windows UA）→ phone false で false
it('[REQ-APP-03] an iPad that says Macintosh is still iOS', ...);  // Macintosh UA + maxTouchPoints 5 → 'ios'

// tests/app/installPrompt.test.ts（EventTarget に偽の beforeinstallprompt を送る）
it('[REQ-APP-02] keeps the install prompt that arrived before anyone asked, and uses it once', ...);
// preventDefault が呼ばれる / available true / prompt() が偽の prompt を呼び 'accepted' / その後 available false で prompt() は 'unavailable'
it('[REQ-APP-02] knows when the app was installed', ...);  // appinstalled → installed true、listener が呼ばれる

// tests/app/installGuide.test.ts
it('[REQ-APP-02] on Android one button asks Chrome to install, then says to open it from the home screen', ...);
// install-button を押す → prompt 1 回 → GUIDE_COPY.installed が出て install-button がない
it('[REQ-APP-02] if the person cancels, the guide stays and shows the menu steps', ...);  // dismissed → GUIDE_COPY.androidMenu
it('[REQ-APP-02] without a prompt it shows the menu steps, and a prompt that arrives later brings the button', ...);
it('[REQ-APP-03] on iPhone it shows the three steps with the share icon, and that browser courses do not move', ...);
// install-steps の li が 3 つで文が GUIDE_COPY.iosSteps、1 つ目に svg、install-note が GUIDE_COPY.iosNote
it('[REQ-APP-01] "このまま あそぶ" closes the guide and lets the child play', ...);  // install-guide が消え、onPlayHere が 1 回
it('[REQ-APP-04] the guide speaks to parents in ordinary Japanese, word for word', ...);  // GUIDE_COPY の全値が上の制約のとおり

// tests/app/listScreen.test.ts
it('[REQ-APP-01] the list has the add-to-home-screen button only when the guide is offered', ...);
// ctx.installGuide あり → open-install-guide が出て、押すと呼ばれる / なし → ボタンなし
```

`e2e/install.spec.ts`（両方のプロジェクト。エミュレーションが `(pointer: coarse)` にならないブラウザでは、理由を書いて skip。実機は MC-20・MC-21）:

```ts
test('[REQ-APP-01] in a phone browser the guide opens first, and the child can play from it', ...);
// goto → install-guide が見える → 「このまま あそぶ」→ 消える → あたらしく つくる → はしらせる → おわり → result-row が 8
test('[REQ-APP-01] the list button opens the guide again', ...);
test('[REQ-APP-02] on Android a prompt from Chrome is used by the install button', ...);  // android のみ
// page.evaluate で prompt と userChoice を持つ偽の beforeinstallprompt を window に送る → install-button → 偽の prompt が呼ばれた → installed の文
test('[REQ-APP-03] on iPhone the guide shows the steps and the course note', ...);  // iphone のみ
test('[REQ-APP-01] on a short landscape Safari screen the play button can still be reached', ...);
// setViewportSize({ width: 852, height: 330 }) → 「このまま あそぶ」を scrollIntoViewIfNeeded して押せる
```

- [ ] **Step 2: 失敗を確認** — Run: `npx vitest run tests/app` / Expected: 新しいテストが FAIL（モジュールがない）

- [ ] **Step 3: 実装する** — 上の Interfaces のとおり。技術設計に DES-22 を足す（要件: REQ-APP-01〜06。モジュール: この Task の `src/app/appEnv.ts`, `src/app/installPrompt.ts`, `src/app/installGuide.ts`, `src/app/guideCopy.ts`）。中身は改訂4の追加の制約と、この Task・Task 25・Task 26 の Interfaces を文にしたもの。DES-12 の文言の項に「おうちの方向けの案内は GUIDE_COPY（REQ-APP-04）」を足す。`manual-checks.md` の末尾に次の 2 行を足す:

```
- [ ] [MC-20] (REQ-APP-01, REQ-APP-03, REQ-APP-04, REQ-APP-06) iPhone 14 Pro 実機: Safari で開くと案内が出て、書いてある手順（共有ボタン →「ホーム画面に追加」→「追加」）が Safari の画面と合っている。その手順で追加したアイコンから開くと、案内も一覧の「ホーム画面に追加」も出ない。Safari で「このまま あそぶ」を押すと遊べる。Safari のコース作りとレースで、左端から右へスワイプしても画面が変わらない
- [ ] [MC-21] (REQ-APP-01, REQ-APP-02, REQ-APP-05, REQ-APP-06) Android 実機（Chrome）: 案内の「ホーム画面に追加」で Chrome の確認が出て、追加できる。追加したアイコンから開くと、上の時計の列と下の操作バーのない全画面で、案内が出ない。ブラウザで「このまま あそぶ」を押すと全画面になり、戻るで全画面から抜けても、次に触れると全画面に戻る。どの画面でも戻るジェスチャーで画面が変わらず、アプリも閉じない。端末がなければ「未確認」と書く
```

- [ ] **Step 4: 通ることを確認** — Run: `npm run check` と `npx playwright test` / Expected: すべて成功（requirements 70、gaps 0。skip は理由つき）

- [ ] **Step 5: コミット** — `git commit -m "feat(app): offer to add the app to the home screen when it is opened in a phone browser"`

### Task 25: 全画面

**Traces:** DES-18, DES-22, REQ-APP-05

**Files:**
- Create: `src/app/fullscreen.ts`
- Modify: `vite.config.ts`（マニフェスト）, `src/app/main.ts`（案内の onPlayHere）, `e2e/pwa.spec.ts`, 技術設計（DES-18 に display_override、DES-22 のモジュールに `src/app/fullscreen.ts`）
- Test: `tests/app/fullscreen.test.ts`, `e2e/pwa.spec.ts`

**Interfaces:**
- Consumes: Task 24 の `AppEnv`、`showInstallGuide` の `onPlayHere`
- Produces:
  - `shouldKeepFullscreen(env: AppEnv): boolean` = `env.platform === 'android' && !env.installed`
  - `interface FullscreenHost { readonly fullscreenElement: Element | null; requestFullscreen(): Promise<void>; lockLandscape(): Promise<void>; addEventListener(type: 'fullscreenchange' | 'pointerup', listener: () => void, options?: AddEventListenerOptions): void }`、`keepFullscreen(host?: FullscreenHost): void`
    - 呼んだらすぐ全画面を求める（「このまま あそぶ」のタップの中で呼ぶ）。全画面になったら横向きに固定（`screen.orientation.lock('landscape')`）。どちらの失敗も握りつぶす（console.warn もしない。対応しないブラウザでは何も起きないだけ）
    - 全画面から抜けたら（`fullscreenchange` で `fullscreenElement` が null）、次の `pointerup`（capture）で 1 回だけ全画面を求め直す
    - 2 回目以降の `keepFullscreen()` は何もしない
    - 既定の host は `document.documentElement.requestFullscreen({ navigationUI: 'hide' })` と `screen.orientation.lock`
  - `main.ts`: 案内の `onPlayHere` で、`shouldKeepFullscreen(env)` なら `keepFullscreen()`

- [ ] **Step 1: 失敗するテストを書く**

```ts
// tests/app/fullscreen.test.ts（FullscreenHost の偽物で）
it('[REQ-APP-05] only the Android browser is kept full screen', ...);
// android/未インストール → true。android/installed、ios、other → false
it('[REQ-APP-05] asks for full screen at once, then locks landscape', ...);
it('[REQ-APP-05] after leaving full screen, the next touch asks again, only once', ...);
// fullscreenchange（null）→ pointerup → requestFullscreen が 2 回目。もう一度 pointerup しても 3 回目はない（全画面に戻った後）
it('[REQ-APP-05] a browser without full screen just keeps playing', ...);  // requestFullscreen が reject しても例外が出ない
```

`e2e/pwa.spec.ts` の manifest のテストを `[REQ-TEC-04][REQ-APP-05]` にし、`display: 'standalone'` のまま `display_override: ['fullscreen', 'standalone']` も確かめる。

- [ ] **Step 2: 失敗を確認** — Run: `npx vitest run tests/app/fullscreen.test.ts` / Expected: FAIL

- [ ] **Step 3: 実装する** — 上の Interfaces のとおり

- [ ] **Step 4: 通ることを確認** — Run: `npm run check` と `npx playwright test` / Expected: すべて成功

- [ ] **Step 5: コミット** — `git commit -m "feat(app): open full screen on Android, from the home screen and from the browser"`

### Task 26: 戻る操作を受け止める

**Traces:** DES-01, DES-22, REQ-APP-06

**Files:**
- Create: `src/app/backGuard.ts`, `e2e/back.spec.ts`
- Modify: `src/app/router.ts`, `src/app/main.ts`（必要なら）, 技術設計（DES-01 にルーターの履歴の扱い、DES-22 のモジュールに `src/app/backGuard.ts`）
- Test: `tests/app/backGuard.test.ts`, `tests/app/router.test.ts`

**Interfaces:**
- Produces:
  - `interface GuardWindow { history: Pick<History, 'state' | 'pushState' | 'replaceState'>; addEventListener(type: 'popstate' | 'pointerup', listener: (e: Event) => void, options?: AddEventListenerOptions): void; removeEventListener(...same): void }`、`class BackGuard { constructor(win: GuardWindow, currentHash: () => string); start(): void; stop(): void }`
    - 印の履歴（`{ marblerunGuard: true }`）がないとき、次の `pointerup`（capture）で `pushState({ marblerunGuard: true }, '', currentHash())` する。Chrome は、触れずに足した履歴を「戻る」で飛ばすので、足すのは必ず指の操作の中にする
    - `popstate` で印のない履歴に戻ったら（= 戻る操作）、`replaceState(null, '', currentHash())` で URL を今の画面に書き戻し、印をなくした状態にする（次に触れたとき足し直す）。画面は変えない
    - 印のある履歴への `popstate`（進む）では何もしない
  - `Router`: `go(route)` は `history.replaceState(history.state, '', routeToHash(route))` の後に画面を出す（履歴を足さない。同じ画面への go は今までどおり出し直す）。存在しないコースの画面は `replaceState(history.state, '', '#/')` して一覧へ。`hashchange` は、`parseRoute(location.hash)` が今の画面と違うときだけ画面を変える。`start()` で `new BackGuard(window, () => routeToHash(今の画面)).start()`

- [ ] **Step 1: 失敗するテストを書く**

```ts
// tests/app/backGuard.test.ts（jsdom の history と、送った PopStateEvent で）
it('[REQ-APP-06] a touch adds one guard entry, and only one', ...);
// pointerup → pushState 1 回、state が { marblerunGuard: true }。もう一度 pointerup → 足さない
it('[REQ-APP-06] going back keeps the screen and puts the URL back', ...);
// popstate(state null) → replaceState(null, '', currentHash())。次の pointerup で印を足し直す
it('[REQ-APP-06] going forward onto the guard does nothing', ...);
it('[REQ-APP-06] stop removes the listeners', ...);

// tests/app/router.test.ts（Router を jsdom で。ScreenFactories は mount/unmount を数える偽物、repo は has だけの偽物）
it('[REQ-APP-06] moving between screens does not add history entries', ...);  // go を 3 回 → history.length 変わらず、URL は最後の画面
it('[REQ-APP-06] a hashchange to the screen already shown does not show it again', ...);  // mount の回数が増えない
it('[REQ-CRS-04] a hashchange to another screen still opens it', ...);
```

`e2e/back.spec.ts`（両方のプロジェクト。`./fixtures` から import）:

```ts
test('[REQ-APP-06] going back on the list, in the editor and in a race keeps the screen', ...);
// 一覧で goBack → 一覧のまま（あたらしく つくる が見える）。あたらしく つくる → goBack → コース作りのまま（はしらせる が見え、URL は #/edit/）
// はしらせる → goBack → レースのまま（おわり が見える）
test('[REQ-APP-06] going back during a race does not restart it', ...);
// 記録 ON（video-toggle）で はしらせる → racePhase が running になってから goBack → racePhase は countdown に戻らず running のまま → おわり → save-video が出る
// （記録できないブラウザでは記録 OFF で、racePhase が running のままであることだけ確かめる）
```

- [ ] **Step 2: 失敗を確認** — Run: `npx vitest run tests/app` / Expected: 新しいテストが FAIL

- [ ] **Step 3: 実装する** — 上の Interfaces のとおり。`e2e/race.spec.ts` が `location.hash = ...` で画面を移るところは、違う画面への hashchange なので今までどおり動く

- [ ] **Step 4: 通ることを確認** — Run: `npm run check` と `npx playwright test` / Expected: すべて成功

- [ ] **Step 5: コミット** — `git commit -m "feat(app): keep the screen when the device or browser goes back"`

### 改訂4の仕上げ

- 最終レビュー（ブランチ全体）のあと、`revision-4` を main へローカルでマージし、`npm run check` と `npx playwright test` が通ってから push する（push で配信される）
- 依頼者に MC-20・MC-21 の実機確認をお願いする

## 改訂6（2026-12-15）: 英語版・言語の自動切り替え・縦向きの文言

仕様書 8.8（REQ-LNG-01〜04）、REQ-ENV-01 の例外、10章 改訂6 を実装する。技術設計の DES-23 には、ファイルを作る Task 28 が「モジュール」の行を足す（先に書くと、ファイルがなくて `trace --strict` が落ちるため）。手動確認 MC-22・MC-23 は先に足してあるので、REQ-LNG-01〜04 は最初から設計・タスク・検証でつながる。Task 27 は日本語の文言の変更だけで、言語の仕組みとは独立。

### 改訂6の追加の制約

- 上の Global Constraints はすべてそのまま有効。新しいパッケージは足さない
- Global Constraints の「画面の文字はすべて `COPY` から」の `COPY` は、改訂6から「今の言語の値が入った 1 つのオブジェクト」で、中身は日本語の表 `COPY_JA` と英語の表 `COPY_EN`。ひらがなだけの決まりは `COPY_JA` に（例外は `rotate` の「スマホ」だけ）。`COPY`・`GUIDE_COPY` は、モジュールの最上位では読まず、関数の中で読む
- 言語は `lang.ts` の `Lang = 'ja' | 'en'`。選び方は `detectLang(languages, search)`（`?lang=` が先、次に言語設定の先頭、空なら日本語）
- `COPY_JA` の `rotate`: `スマホを よこむきに してね`
- `COPY_EN` の値（そのまま使う。画面で長さを見て、はみ出すものだけ依頼者に見せて直す）:
  - `appName`: `Marble Run` / `newCourse`: `New` / `deleteConfirm`: `Delete it?` / `delete`: `Delete` / `cancel`: `Cancel` / `back`: `Back` / `undo`: `Undo`
  - `run`: `Go!` / `tabFixed`: `Still` / `tabFree`: `Moving` / `tabForce`: `Power`
  - `rect`: `Rectangle` / `circle`: `Circle` / `triangle`: `Triangle` / `nail`: `Nail` / `spring`: `Spring` / `cannon`: `Cannon` / `fan`: `Fan`
  - `end`: `Done` / `result`: `Results` / `again`: `Again` / `edit`: `Fix up`（Edit から変更。依頼者の選択） / `rotate`: `Turn your phone sideways`
  - `video`: `Recording` / `videoOn`: `ON` / `videoOff`: `OFF`（Video・Record・Don't record から変更。依頼者の選択） / `saveVideo`: `Save video` / `preparingVideo`: `Making the video...`
- `GUIDE_COPY_EN` の値（そのまま使う）:
  - `openButton`: `Add to Home Screen` / `forParents`: `For parents` / `title`: `Add to your home screen to play full screen` / `installButton`: `Add to Home Screen`
  - `installed`: `Added! Open "Marble Run" from your home screen`
  - `androidMenu`: `In Chrome, tap ⋮ at the top right, then "Add to Home screen" or "Install app"`
  - `iosTitle`: `Add this to your Home Screen before you play`
  - `iosSteps`: `['Tap the Share button (at the top or bottom of the screen; if you can\'t see it, tap "...")', 'Tap "Add to Home Screen"', 'Tap "Add" at the top right', 'Open "Marble Run" from your Home Screen and play']`
  - `iosNote`: `Courses made while trying it out will not carry over.`
  - `otherMenu`: `Open your browser menu and tap "Add to Home Screen"`
  - `playHere`: `Play in the browser` / `iosPlayHere`: `Try it out`
- Playwright の既存の E2E は日本語の画面を前提にしているので、`playwright.config.ts` の `use` に `locale: 'ja-JP'` を入れる（既定の en-US だと英語になる）。英語を見る E2E だけ `test.use({ locale: 'en-US' })`

### 改訂6の Review Focus

- 言語設定が `['en-US', 'ja']`（英語が先で、日本語が 2 番目）: 先頭で決めるので英語。日本語の端末は日本語のまま。言語の情報がない・不明なときは日本語 → Task 28 の `detectLang` テスト
- 英語の画面に日本語が残る（最上位で `COPY` を読んで日本語のまま固まる、直書き）: 一覧・コース作り・レース・結果・案内の全部で、画面の文字に日本語がない → Task 29 の E2E
- 英語は長い: 「Recording」「Turn your phone sideways」などが、左の列・タブ・ボタン・縦向きの全面表示からはみ出さない → Task 29 の E2E（ボタンの `scrollWidth <= clientWidth`）と、画面写真の確認
- 言語を変えても同じコースが出る: 日本語で作ったコースが `?lang=en` でも並ぶ → Task 29 の E2E
- 動画の中の見出しが言語に合う（`COPY.result` は描くときに読む） → Task 28 の `videoFrame` テスト
- ホーム画面のアイコンの名前が英語になるか（iPhone は `apple-mobile-web-app-title`、Android は追加のときのマニフェスト）: 端末ごとの動き → MC-22・MC-23

---

### Task 27: 縦向きの文言を「スマホを よこむきに してね」にする

**Traces:** DES-12, REQ-ENV-01, REQ-ENV-02

**Files:**
- Modify: `src/app/copy.ts`（`rotate`）, `src/app/style.css`（文字が長くなって収まらないときだけ）, `tests/app/copy.test.ts`, `e2e/list.spec.ts`, `e2e/race.spec.ts`, 技術設計（DES-12 の縦向きの文言）
- Test: `tests/app/copy.test.ts`, `e2e/list.spec.ts`, `e2e/race.spec.ts`

**Interfaces:**
- Produces: `COPY.rotate` = `スマホを よこむきに してね`（空白は 分かち書き。ほかの文言と同じ）

- [ ] **Step 1: 失敗するテストを書く**

```ts
// tests/app/copy.test.ts
// '[REQ-ENV-01] every UI string is hiragana only' は、例外の語（'スマホ'）を取り除いてから、今までの正規表現で確かめる
//   const ALLOWED_WORDS = ['スマホ'];  // REQ-ENV-01 の例外（依頼者の指定、改訂6）。増やすときは仕様書も直す
// '[REQ-ENV-01] has the exact strings the screens use' の rotate を 'スマホを よこむきに してね' に
```

`e2e/list.spec.ts`・`e2e/race.spec.ts` の `getByText('よこに してね')` を `getByText('スマホを よこむきに してね')` に、race.spec のテスト名も合わせる。

- [ ] **Step 2: 失敗を確認** — Run: `npx vitest run tests/app/copy.test.ts` / Expected: FAIL（rotate が違う）

- [ ] **Step 3: 実装する** — `COPY.rotate` を替え、`copy.ts` の先頭のコメントに「例外は rotate の『スマホ』だけ」と書く。縦向き（幅 390px）の全面表示に収まるか、`.rotate-overlay` の文字の大きさを画面写真で確かめ、はみ出すときだけ `style.css` を直す。技術設計の DES-12 の「縦向きでは…」を新しい文言にする

- [ ] **Step 4: 通ることを確認** — Run: `npm run check` と `npx playwright test` / Expected: すべて成功

- [ ] **Step 5: コミット** — `git commit -m "feat(app): tell the child to turn the phone sideways, in words"`

### Task 28: 言語の選び方と、英語の文言の表

**Traces:** DES-12, DES-23, REQ-LNG-01, REQ-LNG-02, REQ-LNG-03, REQ-LNG-04, REQ-ENV-01

**Files:**
- Create: `src/app/lang.ts`, `tests/app/lang.test.ts`
- Modify: `src/app/copy.ts`, `src/app/guideCopy.ts`, `src/app/main.ts`, `playwright.config.ts`, `tests/app/copy.test.ts`, `tests/app/installGuide.test.ts`, `tests/render/videoFrame.test.ts`, 技術設計（DES-23 に「モジュール」の行）
- Test: 上の `tests/`

**Interfaces:**
- Consumes: 既存の `COPY` / `GUIDE_COPY` を読む画面（`listScreen`・`editorScreen`・`raceScreen`・`resultOverlay`・`installGuide`・`videoFrame`・`main`）。読む場所が関数の中かを、`grep -n "COPY" src` で確かめる
- Produces:
  - `copy.ts`: `COPY_JA`（今の値。`rotate` は Task 27）、`type CopyKey = keyof typeof COPY_JA`、`COPY_EN: Record<CopyKey, string>`、`COPY: Record<CopyKey, string>`（初期値は `{ ...COPY_JA }`）
  - `guideCopy.ts`: `GUIDE_COPY_JA`（今の値）、`GUIDE_COPY_EN`（型は同じ形。`iosSteps` は `readonly string[]`）、`GUIDE_COPY`（初期値は `GUIDE_COPY_JA` の複製）
  - `lang.ts`: `type Lang = 'ja' | 'en'`、`detectLang(languages: readonly string[], search?: string): Lang`、`setLanguage(lang: Lang, doc?: Document): void`、`currentLang(): Lang`
    - `detectLang`: `search`（`?lang=en` など）の `lang` が `en`・`ja` ならそれ。なければ `languages[0]` を小文字にして `ja` で始まれば `'ja'`、空なら `'ja'`、それ以外 `'en'`
    - `setLanguage`: `Object.assign` で `COPY`・`GUIDE_COPY` の中身を入れ替える。`doc.documentElement.lang`、`doc.title`（`COPY.appName`）、`<meta name="apple-mobile-web-app-title">` の content を `COPY.appName` にする。何度呼んでもよい
  - `main.ts`: `main()` の一番最初（`detectAppEnv` より前、何も await しない前）で `setLanguage(detectLang(navigator.languages, location.search))`
  - `playwright.config.ts`: `use` に `locale: 'ja-JP'`

- [ ] **Step 1: 失敗するテストを書く**

```ts
// tests/app/lang.test.ts（jsdom）
it('[REQ-LNG-01] the first language decides: Japanese stays Japanese, every other language gets English', ...);
// ['ja-JP'], ['ja'], ['JA-jp','en'] → 'ja' / ['en-US','ja'], ['fr-FR'], ['zh-CN'] → 'en'
it('[REQ-LNG-01] with no language information it stays Japanese', ...);   // [] → 'ja'
it('[REQ-LNG-01] ?lang=en and ?lang=ja decide for themselves, other values are ignored', ...);
//  detectLang(['ja'], '?lang=en') → 'en' / detectLang(['en-US'], '?lang=ja') → 'ja' / detectLang(['en-US'], '?lang=xx') → 'en'
it('[REQ-LNG-02][REQ-LNG-03] setLanguage swaps COPY and GUIDE_COPY, and back', ...);
//  'en' → COPY.newCourse 'New'、GUIDE_COPY.iosSteps が英語の 4 つ / 'ja' → 日本語に戻る。afterEach で 'ja' に戻す
it('[REQ-LNG-04] setLanguage sets <html lang>, the page title and the iPhone home screen name', ...);
//  'en' → lang 'en'、title 'Marble Run'、meta の content 'Marble Run' / 'ja' → 'ja'、'まーぶるらん'

// tests/app/copy.test.ts
it('[REQ-LNG-02] the English table has the same keys and only plain English', ...);   // キーが COPY_JA と同じ。値は ASCII の英数字・空白・記号だけ（日本語がない）
it('[REQ-LNG-02] has the exact English strings', ...);   // 上の COPY_EN の全部（依頼者が見る一覧）
// tests/app/installGuide.test.ts
it('[REQ-LNG-03] the English guide is word for word, and the iPhone guide shows it', ...);
//  GUIDE_COPY_EN の全部。setLanguage('en') で iOS の案内を開くと、見出し・4 つの手順・「Try it out」のボタンが英語（afterEach で 'ja' に戻す）
// tests/render/videoFrame.test.ts
it('[REQ-LNG-02] the heading in the video follows the language', ...);   // 'en' で fillText に 'Results'
```

- [ ] **Step 2: 失敗を確認** — Run: `npx vitest run tests/app/lang.test.ts tests/app/copy.test.ts` / Expected: FAIL（`lang.ts` がない）

- [ ] **Step 3: 実装する** — 上の Interfaces のとおり。`COPY_EN` の型が `Record<CopyKey, string>` なので、キーが足りないと `tsc --noEmit` が落ちる。技術設計の DES-23 に「モジュール」の行（`src/app/lang.ts`, `src/app/copy.ts`, `src/app/guideCopy.ts`, `src/app/main.ts`, `vite.config.ts`）を足す。DES-23 の本文・MC-22・MC-23 は計画の時点で足してある（実機の確認は Task 29 のあとでお願いする）

- [ ] **Step 4: 通ることを確認** — Run: `npm run check` と `npx playwright test` / Expected: すべて成功（E2E は `locale: 'ja-JP'` で日本語のまま通る）

- [ ] **Step 5: コミット** — `git commit -m "feat(app): pick Japanese or English from the device language, with English words"`

### Task 29: 英語のマニフェストと、英語の画面全体の確認

**Traces:** DES-18, DES-23, REQ-LNG-02, REQ-LNG-03, REQ-LNG-04

**Files:**
- Create: `e2e/lang.spec.ts`
- Modify: `vite.config.ts`, `src/app/lang.ts`, `src/app/style.css`（はみ出しを直すときだけ）, `e2e/pwa.spec.ts`, 技術設計（DES-18 に英語のマニフェストを 1 行）
- Test: `e2e/lang.spec.ts`, `e2e/pwa.spec.ts`

**Interfaces:**
- Consumes: Task 28 の `setLanguage`、`COPY_EN`、`GUIDE_COPY_EN`
- Produces:
  - `vite.config.ts`: マニフェストの中身を 1 つの定数にし、日本語は `VitePWA({ manifest })` にそのまま渡す。英語は `name`・`short_name`（`Marble Run`）と `lang: 'en'` だけ替えた同じ中身を、小さな Vite プラグイン（`generateBundle` で `this.emitFile`）が `manifest.en.webmanifest` として出す
  - `lang.ts` の `setLanguage`: `<link rel="manifest">` があれば、href の最後の名前を `manifest.en.webmanifest`（英語）・`manifest.webmanifest`（日本語）にする。link がなければ何もしない

- [ ] **Step 1: 失敗するテストを書く**

```ts
// e2e/lang.spec.ts（ほかの E2E と同じく ./fixtures の test。案内は @playwright/test から直接）
test.use({ locale: 'en-US' });
test('[REQ-LNG-01] an English device gets English, and ?lang=ja brings Japanese back', ...);
//  一覧に 'New'、html の lang が 'en'。`./?lang=ja` で 'あたらしく つくる'、lang 'ja'
test('[REQ-LNG-04] the page and the manifest are named Marble Run', ...);
//  title 'Marble Run'、link[rel=manifest] の href が manifest.en.webmanifest で終わり、その中身が name・short_name 'Marble Run'、lang 'en'、icons・display・start_url が日本語のマニフェストと同じ
test('[REQ-LNG-02] the whole flow is English, with no Japanese left and nothing cut off', ...);
//  一覧 → コース作り → レース → 結果。各画面で body の文字に /[ぁ-んァ-ヶ一-龠]/ がない。結果の見出し 'Results'。各画面のすべての button で scrollWidth <= clientWidth + 1
test('[REQ-LNG-02] the portrait overlay is English and fits', ...);   // 縦向き 390×844 で 'Turn your phone sideways' が見え、はみ出さない
test('[REQ-LNG-04] a course made in Japanese is still there in English', ...);
//  同じ context で、日本語のコースを作ってから `./?lang=en` を開くと一覧に出る
test('[REQ-LNG-03] on iPhone Safari the guide is English', ...);   // @playwright/test から直接。見出し・4 つの手順・'Try it out'
// e2e/pwa.spec.ts: '[REQ-LNG-04][REQ-TEC-04] the build also has an English manifest' … manifest.en.webmanifest が取れ、name 'Marble Run'
```

- [ ] **Step 2: 失敗を確認** — Run: `npx playwright test e2e/lang.spec.ts e2e/pwa.spec.ts` / Expected: FAIL（`manifest.en.webmanifest` がない）

- [ ] **Step 3: 実装する** — 上の Interfaces のとおり。E2E が通ったあと、`locale: 'en-US'` で各画面（一覧・コース作り・レース・結果・縦向き・案内）の写真を撮って見て、はみ出し・見切れを `style.css` で直す。言葉を変えないと収まらないときは、変える言葉を ledger に書いて、依頼者に見せる（勝手に変えない）

- [ ] **Step 4: 通ることを確認** — Run: `npm run check` と `npx playwright test` / Expected: すべて成功

- [ ] **Step 5: コミット** — `git commit -m "feat(app): name the app Marble Run in English, with an English manifest, and check the English screens"`

### 改訂6の仕上げ

- 最終レビュー（ブランチ全体）のあと、配信の前に、依頼者に英語の文言の一覧（`COPY_EN`・`GUIDE_COPY_EN`）と、英語の画面写真を見せて確認してもらう。直しがあれば直してから、`revision-6` を main へローカルでマージし、`npm run check` と `npx playwright test` が通ってから push する（push で配信される）
- 依頼者に MC-22・MC-23 の実機確認をお願いする（MC-20・MC-21 も未確認のまま残っている）

---

## 改訂7（2026-12-19）: 縦向きに戻す

仕様書 REQ-ENV-02・REQ-EDT-01・REQ-EDT-02・REQ-CRS-01 と 10章 改訂7 を実装する。縦向きの画面そのものは、試験として 2026-12-17 に main へ入れ済み（コミット ef98402）。この改訂は、仕様・設計・手動確認を縦向きに直し（Task 30）、縦向きで崩れる 3 つを直し（Task 31）、横向き前提だった E2E を縦向きに直す（Task 32）。

### 改訂7の追加の制約

- 上の Global Constraints はすべてそのまま有効。新しいパッケージは足さない
- 縦向きの画面の組み: 上の行（＜ もどる、番号、↶ もどす。右寄せで ● どうが、▶ はしらせる）、中央に Canvas、下にトレイ（タブを横に 3 つ、タイルを横に並べる）。レースは全面の Canvas に、左上の「おわり」とその下のゴールした順の丸
- 基準倍率 `baseScale` は短い辺 / 9。`COPY.rotate` は 日本語 `スマホを たてむきに してね`、英語 `Hold your phone upright`。横向きのとき全面に出し、レース・動画記録・指の操作を止める
- マニフェストの `orientation` は `portrait`、Android の画面固定も `portrait`
- 新しい定数 `HANDLE_EDGE_PX = 22`（🗑 と ↻ を画面の端から内側に収める距離。`config.ts`）、`VIDEO_LAYOUT.unitWidthRatio = 1.7`（動画の丸・結果の大きさの基準 = `min(動画の高さ, 幅 × 1.7)`）

### 改訂7の Review Focus

- 選んだ部品が画面の端にある: 🗑 が画面の外に出て、部品を消せない → Task 31 の `handlePositions` のテスト（🗑・↻ が画面の中）
- 縦長の動画で、8 個の丸の列と結果の板が横にはみ出す → Task 31 の `videoFrame` のテスト（縦長でも丸と板が動画の幅の中）
- 縦向きのカウントダウンの数字が画面の幅より大きい → Task 31 の `renderer` のテスト（数字の大きさは短い辺基準）
- 横向きにしたとき、レースと録画が止まり、縦に戻すと飛ばずに続く → 既存の raceScreen の単体テスト（向きの判定を入れ替え済み）と Task 32 の E2E
- 一覧のサムネイルは横長（16:9）のまま。縦長のコースでは小さく見える → 今回は直さない（依頼者に相談）

---

### Task 30: 仕様・設計・手動確認を縦向きに直す

**Traces:** DES-12, REQ-ENV-02, REQ-EDT-01, REQ-EDT-02, REQ-CRS-01

**Files:**
- Modify: 仕様書（REQ-ENV-02、REQ-CRS-01、REQ-EDT-01、REQ-EDT-02、10章 改訂7）、技術設計（DES-02、DES-12、DES-14、DES-21 の向きの記述）、`docs/superpowers/manual-checks.md`（MC-10 の注、MC-22 の文言、MC-24 を追加）、この計画

この Task は文書だけ（このコミットで済み）。`node scripts/trace.mjs --strict` が「抜け 0」で通ることを確かめる。

### Task 31: 縦向きで崩れる 3 つを直す

**Traces:** DES-11, DES-21, REQ-EDT-03, REQ-RAC-12, REQ-RAC-13

**Files:**
- Modify: `src/render/handles.ts`, `src/render/videoFrame.ts`, `src/render/renderer.ts`, `src/config.ts`
- Test: `tests/render/view.test.ts`（`handlePositions`）, `tests/render/videoFrame.test.ts`, `tests/render/renderer` 系（カウントダウン）

**Interfaces:**
- `handlePositions(part, view, vp)`: `rotate` と `trash` の x・y を `[HANDLE_EDGE_PX, vp.width - HANDLE_EDGE_PX]`・`[HANDLE_EDGE_PX, vp.height - HANDLE_EDGE_PX]` に収める。四すみは変えない（描画と当たり判定は同じ関数を使うので、そろったまま）
- `drawVideoFrame`: `VIDEO_LAYOUT` の割合を掛ける基準を `unit = Math.min(size.height, VIDEO_LAYOUT.unitWidthRatio * size.width)` にする（横長の動画では今までと同じ値）
- `Renderer.drawCountdown`: 数字の大きさの基準を `Math.min(vp.width, vp.height)` にする

- [ ] **Step 1: 失敗するテストを書く**

```ts
// tests/render/view.test.ts  describe('handlePositions')
it('[REQ-EDT-03] keeps 🗑 and ↻ inside the canvas when the part is at the edge', ...);
//  幅 390 × 高さ 600 の画面で、右端ぎりぎりに置いた部品でも 🗑 と ↻ の x・y が [22, 390-22]・[22, 600-22] の中。四すみは今までの計算どおり（外に出てよい）
// tests/render/videoFrame.test.ts
it('[REQ-RAC-13] on a tall video the finished dots and the result panel stay inside the width', ...);
//  size 324×720 で 8 個の丸と結果を描き、丸の右端・板の右端が 324 以内、板の左端が 0 以上。size 1600×720 の既存の数字は変わらない
// tests/render/ のカウントダウン
it('[REQ-RAC-12] the countdown digit is sized by the short side', ...);   // 縦向き 390×844 の canvas で、文字の大きさが 390 × sizeRatio × scale
```

- [ ] **Step 2: 失敗を確認** — Run: `npx vitest run tests/render` / Expected: FAIL（🗑 が外、丸が 324 を超える、文字が高さ基準）
- [ ] **Step 3: 実装する** — 上の Interfaces のとおり。`HANDLE_EDGE_PX`・`unitWidthRatio` は `config.ts` に。🗑 が ne の四すみの上に重なって押し分けられなくなる場合は、当たり判定の優先（`gestures.ts`）で 🗑 を先にする
- [ ] **Step 4: 通ることを確認** — Run: `npm run check` / Expected: すべて成功
- [ ] **Step 5: コミット** — `git commit -m "fix(render): keep 🗑 and ↻ on screen, and size the video and countdown by the short side"`

### Task 32: E2E を縦向きに直す

**Traces:** DES-12, REQ-ENV-02, REQ-EDT-01, REQ-EDT-02, REQ-EDT-03, REQ-RAC-05, REQ-CRS-01, REQ-CRS-02, REQ-TEC-04, REQ-APP-01

**Files:**
- Modify: `e2e/list.spec.ts`, `e2e/race.spec.ts`, `e2e/lang.spec.ts`, `e2e/editor.spec.ts`, `e2e/pwa.spec.ts`, `e2e/install.spec.ts`, `playwright.config.ts`（縦向きの機種にしてある）

直すテスト（縦向きの機種で落ちる 26 件のうち、`back.spec.ts` の既知の不安定な 1 つを除く）:
- 向きの案内: 横向きで「スマホを たてむきに してね」が見える（list・race・lang。折り返しが単語の途中でない確認も）
- マニフェスト: `orientation: 'portrait'`（pwa）
- 配置: 上の行のボタンがキャンバスの上、タイルがキャンバスの下（editor の REQ-EDT-01・02）、ゴールした順の丸が「おわり」の下（race の REQ-RAC-05）
- 縦向きの視野（横 9u）に収まる位置へ置く（editor の REQ-CRS-01・02 は x = 94 → 86。AG-01 のズームの上限は 0.6 → 0.7）、🗑 の押下（EDT-03 と AG-01。Task 31 で直る）
- 案内の「短い画面でも遊ぶボタンに届く」を縦向きの短い Safari で（install）

- [ ] **Step 1: 縦向きで流して落ちる理由を確かめる** — Run: `npx playwright test`（出力はファイルへ） / Expected: 上の 25 件が落ちる
- [ ] **Step 2: テストを直す** — 上の方針で。テストの意図（何を確かめるか）は変えず、向きと座標だけ縦向きにする
- [ ] **Step 3: 通ることを確認** — Run: `npm run check` と `npx playwright test` / Expected: すべて成功（`back.spec.ts` の既知の不安定な 1 件は、1 ワーカーで通る）
- [ ] **Step 4: コミット** — `git commit -m "test(e2e): check the portrait screens"`

### Task 33: 一覧のサムネイルを縦長にする（2026-12-19 追加）

依頼者が実機確認のあとで「一覧のサムネイルは縦向きが良い」と決めた（10章 改訂7 の REQ-CRS-04）。

**Traces:** DES-12, DES-17, REQ-CRS-04

**Files:**
- Modify: `src/config.ts`（`THUMB_W = 180`, `THUMB_H = 320`）, `src/storage/repository.ts`, `src/app/listScreen.ts`, `src/app/style.css`（`.course-thumb` の `aspect-ratio: 9 / 16`）
- Test: `tests/storage/repository.test.ts`, `tests/app/listScreen.test.ts`, `e2e/list.spec.ts`

**Interfaces:**
- `CourseRepository.putThumbnail(id: string, thumbnail: string): Promise<void>` — サムネイルだけを書く
- `IdbCourseRepository`: サムネイルのキーは `thumb-tall:<id>`。`list()` は古い `thumb:<id>` を読まない（`thumbnail: null`）。`put` でサムネイルを書くとき・`putThumbnail`・`remove` は、古い `thumb:<id>` も消す
- 一覧: `thumbnail: null` のコースは、カードを出したあとで `get` → `makeThumbnail` → `putThumbnail` し、カードの絵を入れる

- [ ] **Step 1: 失敗するテストを書く**
```ts
// tests/storage/repository.test.ts
it('[REQ-CRS-04] a thumbnail saved before revision 7 (wide, under thumb:) is not listed, and goes away when a new one is saved', ...);
it('[REQ-CRS-04] putThumbnail saves only the thumbnail', ...);   // コース本体は書かない
// tests/app/listScreen.test.ts
it('[REQ-CRS-04] a course without a thumbnail gets one made and saved, and the card shows it', ...);
// e2e/list.spec.ts
test('[REQ-CRS-04] the list thumbnail is tall, like the portrait screen', ...);   // 絵の高さ > 幅（表示も、画像そのものも）
```
- [ ] **Step 2: 失敗を確認** — Run: `npx vitest run tests/storage tests/app/listScreen.test.ts` / Expected: FAIL
- [ ] **Step 3: 実装する** — 上の Interfaces のとおり
- [ ] **Step 4: 通ることを確認** — Run: `npm run check` と `npx playwright test e2e/list.spec.ts` / Expected: すべて成功
- [ ] **Step 5: コミット** — `git commit -m "feat(list): tall thumbnails, remade for courses saved before"`

### 改訂7の仕上げ

- 最終レビューは、依頼者が求めていないので呼ばない（実装者の自己レビュー）。結果の報告にその旨を書く
- `revision-7` を main へローカルでマージし、`npm run check` と `npx playwright test` が通ってから push する。配信後、公開サイトを確かめる
- 依頼者に MC-24 の実機確認をお願いする（MC-20〜23 も未確認のまま残っている）

## 改訂8（2026-12-19）: 一覧を正方形のタイルにし、画面の幅いっぱいに並べる

仕様書 10章 改訂8 の REQ-CRS-04 を実装する。依頼者がモック（番号帯の版と札の版）を見て、番号帯の版に決めた。

### 改訂8の追加の制約

- 上の Global Constraints はすべてそのまま有効。新しいパッケージは足さない
- カードは画面の幅いっぱいに、入るだけの列（`grid-template-columns: repeat(auto-fill, minmax(min(180px, calc((100% - 12px) / 2)), 1fr))`。カードの幅 180px 以上、少なくとも 2 列。393px の iPhone は 2 列、700px は 3 列）。依頼者が最初の 2 列固定のあとで「画面に合わせて横に整数個」に決めた。サムネイルの画像は正方形（`THUMB_W = THUMB_H = 240`。画素数は縦長の 180 × 320 とほぼ同じ。画面のタイルの大きさではない）、その下に今の番号の帯。✕ は今のまま右上
- 帯の高さは今のまま（あとでコース名を入れても形を変えずに済む）

### Task 34: 一覧を正方形のタイルにし、画面の幅いっぱいに並べる（2026-12-19 追加）

**Traces:** DES-12, DES-17, REQ-CRS-04

**Files:**
- Modify: `src/config.ts`（`THUMB_W = 240`, `THUMB_H = 240`）, `src/storage/repository.ts`, `src/app/listScreen.ts`（説明のみ）, `src/app/style.css`（`.course-grid`, `.course-card`, `.course-thumb`）
- Test: `tests/storage/repository.test.ts`, `e2e/list.spec.ts`

**Interfaces:**
- `IdbCourseRepository`: サムネイルのキーは `thumb-square:<id>`。`list()` は前の `thumb:<id>`・`thumb-tall:<id>` を読まない（`thumbnail: null`。一覧が正方形で作り直す）。`put` でサムネイルを書くとき・`putThumbnail`・`remove` は、前の 2 つも消す

- [x] **Step 1: 失敗するテストを書く**
```ts
// tests/storage/repository.test.ts
it('[REQ-CRS-04] a thumbnail saved before revision 8 (wide or tall) is not listed, and goes away when a new one is saved', ...);
it('[REQ-CRS-04] putThumbnail saves only the thumbnail, and clears the ones from before revision 8', ...);
it('[REQ-CRS-04] remove also deletes the thumbnails from before revision 8', ...);
// e2e/list.spec.ts
test('[REQ-CRS-04] the list shows square cards, as many to a row as fit the width (at least two), filling it', ...);   // 320・393・430px は 2 列、700px は 3 列、1000px は 5 列。絵が正方形、行が幅を端から端まで埋める、番号は絵の下
test('[REQ-CRS-04] a course saved before revision 8 with a wide or tall thumbnail gets a square one in the list', ...);
```
- [x] **Step 2: 失敗を確認** — Run: `npx vitest run tests/storage/repository.test.ts` / Expected: FAIL
- [x] **Step 3: 実装する** — 上の Interfaces と制約のとおり
- [x] **Step 4: 通ることを確認** — Run: `npm run check` と `npx playwright test` / Expected: すべて成功
- [x] **Step 5: コミット** — `git commit -m "feat(list): square thumbnails, two to a row"`、`git commit -m "feat(list): as many columns as fit the width, at least two"`

### 改訂8の仕上げ

- 作業ブランチに push し、main へのマージ（配信）は依頼者の確認のあとで行う
- 依頼者に MC-25 の実機確認をお願いする

## 改訂9（2026-12-19）: ホーム画面に追加のボタンを外す

仕様書 10章 改訂9 の REQ-APP-01・REQ-APP-02 を実装する。依頼者が Android 実機で、一覧のボタンが案内を開くだけであること、アプリを消したあとも案内に追加のボタンが出ないことを見て決めた。

### 改訂9の追加の制約

- 上の Global Constraints はすべてそのまま有効。新しいパッケージは足さない
- 一覧の見出しは題名と「あたらしく つくる」だけ。Android の案内はいつも `GUIDE_COPY.androidMenu`、入れ終わったら `GUIDE_COPY.installed`。`GUIDE_COPY` から `openButton`・`installButton` を外す。`beforeinstallprompt` は受け取らない（preventDefault しない）

### Task 35: ホーム画面に追加のボタンを外す（2026-12-19 追加）

**Traces:** DES-22, REQ-APP-01, REQ-APP-02

**Files:**
- Create: `src/app/appInstalled.ts`
- Delete: `src/app/installPrompt.ts`, `tests/app/installPrompt.test.ts`
- Modify: `src/app/installGuide.ts`, `src/app/main.ts`, `src/app/listScreen.ts`, `src/app/router.ts`（`AppContext.installGuide` を外す）, `src/app/guideCopy.ts`, `src/app/style.css`（`.list-install`, `.install-guide-install`）
- Test: `tests/app/appInstalled.test.ts`, `tests/app/installGuide.test.ts`, `tests/app/listScreen.test.ts`, `e2e/install.spec.ts`

**Interfaces:**
- `appInstalled.ts`: `interface AppInstalled { readonly installed: boolean; subscribe(listener: () => void): () => void }`、`watchAppInstalled(win?: Window): AppInstalled`（`appinstalled` だけを見る）
- `showInstallGuide(parent: HTMLElement, opts: { env: AppEnv; install: AppInstalled; onPlayHere(): void }): { close(): void }`

- [x] **Step 1: 失敗するテストを書く**
```ts
// tests/app/appInstalled.test.ts
it('[REQ-APP-02] knows when the app was installed', ...);
it('[REQ-APP-02] stops telling a listener once it unsubscribes', ...);
it('[REQ-APP-02] leaves Chrome\'s own install prompt alone (the app has no install button of its own)', ...);  // defaultPrevented が false
// tests/app/installGuide.test.ts
it('[REQ-APP-02] on Android it shows the Chrome menu steps and no add button, even when Chrome could install', ...);  // ボタンは「このまま あそぶ」だけ
// tests/app/listScreen.test.ts
it('[REQ-APP-01] the header has only the title and the new-course button (no add-to-home-screen button)', ...);
// e2e/install.spec.ts
test('[REQ-APP-01] the guide opens again each time the page opens, and the list has no add button', ...);  // 閉じる → ボタンなし → 再読み込みで案内
test('[REQ-APP-02] on Android the guide shows the Chrome menu steps, with no add button even when Chrome could install', ...);  // 偽の beforeinstallprompt → 手順の文・ボタンは「このまま あそぶ」だけ → appinstalled で installed の文
```
- [x] **Step 2: 失敗を確認** — Run: `npx playwright test e2e/install.spec.ts` / Expected: FAIL（一覧にボタンがある、`beforeinstallprompt` が preventDefault される）
- [x] **Step 3: 実装する** — 上の Interfaces と制約のとおり
- [x] **Step 4: 通ることを確認** — Run: `npm run check` と `npx playwright test` / Expected: すべて成功
- [x] **Step 5: コミット** — `git commit -m "feat(guide): drop the add-to-home-screen buttons"`

### 改訂9の仕上げ

- main で作業し、push（配信）は依頼者の確認のあとで行う
- 依頼者に MC-21（Android）の実機確認をお願いする
