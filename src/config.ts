export const WORLD_WIDTH = 160;
export const WORLD_HEIGHT = 180;
export const SCREEN_W = 16;
export const SCREEN_H = 9;
export const GRAVITY = 40;
export const FIXED_DT = 1 / 120;
/** Rapier が 1 ステップ（FIXED_DT）を分けて積分する数（numSolverIterations の既定値）。大砲の通り道の軌跡はこの分け方で求める。 */
export const PHYSICS_SUBSTEPS = 4;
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
export const WALL_THICKNESS = 1;
export const SPRING_SPEED = 20;
export const SPRING_SENSOR = 0.15;
export const SPRING_COOLDOWN = 0.2;
export const CANNON_SPEED = 23;
export const CANNON_COOLDOWN = 0.25;
export const CANNON_MAX_RADIUS = 0.6;
export const CANNON_EXIT_GAP = 0.3;
/** 大砲の取り込みの箱が筒からはみ出す幅（u）。MARBLE_RADIUS より大きく（筒に触れたマーブルの中心は箱に入る）、CANNON_EXIT_GAP より小さい（撃ち出す位置は箱の外）。 */
export const CANNON_INTAKE_MARGIN = 0.25;
/** 取り込んでから撃つまでのため（秒）。取り込んだ物体ごとに数える。 */
export const CANNON_CHARGE_SECONDS = 0.5;
/**
 * レースでは大砲の弾ごとに、速さを ±CANNON_SPEED_JITTER の範囲で CANNON_SPEED_STEP 刻みにずらす
 * （−3.0%, −2.9%, …, +3.0% の 61 段階から、レースの種で一様に選ぶ）。向きはずらさない。
 * 同じ大砲から出たマーブルに少しずつ差がつく。コードの固定値で、遊ぶ人が変える設定はない。
 */
export const CANNON_SPEED_JITTER = 0.03;
export const CANNON_SPEED_STEP = 0.001;
/**
 * 大砲の通り道（コース作りで描く帯。DES-08, DES-15）。seconds は、壁にも落下の線にも届かないときに追う長さ（秒）、
 * sampleSteps はそのうち何ステップごとに点を残すか、alpha は帯と縁の不透明度。
 */
export const CANNON_PATH = { seconds: 4, sampleSteps: 4, alpha: 0.25 } as const;
export const FAN_RANGE = 4;
export const FAN_ACCEL = 48;
export const PART_MIN_SIZE = 0.2;
export const PART_MAX_SIZE = 9;
export const SNAP_ANGLE = (5 * Math.PI) / 180;
export const SNAP_DISTANCE = 0.3;
export const SNAP_GAP = 0.002;
export const SNAP_LIFT_STEP = 0.02;
export const GHOST_SECONDS = 2;
export const GHOST_POS_EPS = 0.05;
export const GHOST_ANGLE_EPS = (3 * Math.PI) / 180;
export const GHOST_ALPHA = 0.35;
export const UNDO_LIMIT = 50;
export const AUTOSAVE_DELAY_MS = 500;
export const CAMERA_PADDING = 1.5;
/** レースの zoom の範囲 [いちばん引き, いちばん寄り]。改訂3 で縦横 2 倍の広さを映すよう、[0.5, 1.0] から半分にした（寄りで縦 18u）。 */
export const RACE_ZOOM = [0.25, 0.5] as const;
export const EDITOR_ZOOM = [0.25, 2.0] as const;
export const GOAL_HOLD_SECONDS = 2;
export const MANUAL_CAMERA_TIMEOUT = 3;
export const CAMERA_SMOOTHING = 6;
export const CAMERA_LOOKAHEAD = 0.3;
export const CAMERA_LOOKAHEAD_MAX = 0.25;
export const TRAIL_FRAMES = 8;
export const TRAIL_MIN_SPEED = 6;
/** 背景の模様の間隔（u）。点は 1u ごと、線は 4u ごと。世界座標に固定する。 */
export const GRID_DOT = 1;
export const GRID_LINE = 4;
export const THUMB_MARGIN = 1;
export const THUMB_JPEG_QUALITY = 0.7;
/** コース一覧のサムネイルの大きさ（px。16:9）。 */
/** 一覧のサムネイルの画像の大きさ（px。画面のタイルの大きさではない。タイルは画面の幅に合わせて伸び縮みする）。正方形（改訂8。一覧を正方形のタイルにした。改訂7では縦長 9:16、それより前は横長）。 */
export const THUMB_W = 240;
export const THUMB_H = 240;
export const RESULT_DELAY_SECONDS = 1.5;
export const DRAG_THRESHOLD_PX = 6;
export const HANDLE_HIT_PX = 28;
export const PART_HIT_TOLERANCE_PX = 10;
export const ROTATE_HANDLE_OFFSET_PX = 36;
export const SELECTION_PAD_PX = 4;
/** 選択枠の、部品のローカルの軸ごとの最小の半分の大きさ（画面 px）。小さい部品でも、四すみ・↻・🗑 が指の届く間隔に離れる（DES-11）。 */
export const SELECTION_MIN_HALF_PX = 28;
export const TRASH_OFFSET_PX = 28;
/** ↻ と 🗑 の中心が、画面の縁から離れる最小の距離（CSS px）。縁の部品でも指で押せる所に引き入れる（DES-11）。 */
export const HANDLE_EDGE_PX = 22;
/** 置けなかった部品を揺らす時間（ms）、横の振れ幅（CSS px）、その間の往復の回数（DES-11）。 */
export const REJECT_SHAKE_MS = 300;
export const REJECT_SHAKE_PX = 6;
export const REJECT_SHAKE_CYCLES = 3;
/** トレイのタイルの絵（CSS px）。部品は絵の枠の fill の割合に収める。くぎは半径 nailPx の丸（DES-12）。 */
export const TILE_ICON = { w: 56, h: 30, fill: 0.8, nailPx: 7 } as const;
/** コツン音（DES-16）。音量は 最小 + 速さ × PER_SPEED を最小〜最大に収める。HIT_SOUND_MS は音の長さ。次の 2 つは鳴らしすぎ防止で、同じマーブルの最短間隔（ms）と全体の毎秒の上限。 */
export const HIT_VOLUME_MIN = 0.05;
export const HIT_VOLUME_MAX = 0.6;
export const HIT_VOLUME_PER_SPEED = 0.05;
export const HIT_SOUND_MS = 40;
export const HIT_MIN_INTERVAL_MS = 80;
export const HIT_MAX_PER_SECOND = 12;
/**
 * 音がたまって割れるのを防ぐ（DES-16）。出力は 音ごとのゲイン → マスターゲイン（SOUND_MASTER_GAIN）→ コンプレッサ → 出力。
 * コツン音は、開始時刻が HIT_BURST_WINDOW_MS 以内の音を HIT_BURST_MAX 個までにし、各音の開始を 0〜HIT_JITTER_MS ずらして同じ位相で重ならないようにする。
 * チャイムは、ファンファーレが鳴っている間と、前のチャイムから CHIME_MIN_GAP_MS 以内は鳴らさない。
 */
export const SOUND_MASTER_GAIN = 0.5;
export const HIT_BURST_MAX = 3;
export const HIT_BURST_WINDOW_MS = 15;
export const HIT_JITTER_MS = 8;
export const CHIME_MIN_GAP_MS = 120;
/**
 * 合成する音の形（src/audio/sound.ts）。hz は周波数、s は秒。attackS は立ち上がり、silence は指数で減衰させる先の音量（0 にはできない）。
 * fanfare は 1 位のゴールでド・ミ・ソ・ド（C5 E5 G5 C6）を stepS ごとに鳴らし、最後の音だけ長く伸ばす。chime は 2 位以降の短い 2 音。
 */
export const SOUND = {
  attackS: 0.002,
  silence: 0.0001,
  /** 音が止まってから発振器を止めるまでの余裕（s）。 */
  stopPadS: 0.02,
  hit: { wave: 'triangle', hz: 880, endHz: 440 },
  fanfare: { wave: 'triangle', hz: [523.25, 659.25, 783.99, 1046.5], stepS: 0.13, noteS: 0.22, lastNoteS: 0.6, volume: 0.25 },
  chime: { wave: 'sine', hz: [880, 1318.5], stepS: 0.09, noteS: 0.25, volume: 0.2 },
} as const;
/**
 * 動画記録（DES-21, REQ-RAC-12〜14）。
 * COUNTDOWN: 数字は digits 個を digitSeconds ずつ。各数字は最初の popSeconds で拡大率が startScale → peakScale へ大きくなり（透明度 1）、
 * 残りで peakScale → endScale へ縮みながら透明度 1 → 0 へ消える。sizeRatio は、数字の大きさ（表示の短い辺に対する割合。拡大率 1 のとき）。
 * RECORD_TAIL_SECONDS: 結果を出してから記録を止めるまでの秒数。
 * VIDEO: 動画の高さ（px。横は画面の縦横比）、毎秒のフレーム数、ビットレート（bps）、データを受け取る間隔（ms）、
 * レースの canvas の縦横比が動画の縦横比からずれていてよい割合（これを超えた形の絵は動画に写さない。偶数への丸めや dpr の丸めのずれは十分に収まる）、
 * maxSeconds: 記録の長さの上限（秒）。止めていない間のフレームの時間で数え、達したらそこで記録を止める（動画は残る）。
 */
export const COUNTDOWN = { digits: 3, digitSeconds: 1, popSeconds: 0.15, startScale: 0.3, peakScale: 1.25, endScale: 0.8, sizeRatio: 0.5 } as const;
export const RECORD_TAIL_SECONDS = 2;
export const VIDEO = { height: 720, fps: 30, bitsPerSecond: 4_000_000, timesliceMs: 1000, aspectTolerance: 0.05, maxSeconds: 600 } as const;
/** 動画の形式の候補。この順に MediaRecorder.isTypeSupported で選ぶ（mp4 を優先）。 */
export const VIDEO_TYPES: readonly string[] = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
];
/** 「どうが」の ON/OFF を覚える localStorage のキー。値は '1'（ON）か '0'（OFF）。 */
export const RECORD_VIDEO_KEY = 'marblerun:recordVideo';
/** ダウンロード用の object URL を取り消すまでの時間（ms）。すぐに取り消すとダウンロードが始まらないことがある。 */
export const DOWNLOAD_REVOKE_MS = 60_000;
/**
 * 動画の絵の配置（src/render/videoFrame.ts）。長さは、動画の「単位」に対する割合。単位は 動画の高さ（横長のとき）と
 * unitWidthRatio × 幅（縦長のとき）の小さいほう。unitWidthRatio は、8 個の丸の列と結果の板が幅いっぱいに収まる値（1.7 × 幅 のとき板が幅の約 84%）。
 * dots は上辺のゴールした順の丸（margin は左と上の余白、edgeRatio は縁の太さの直径に対する割合）。
 * panel は結果の白い板、rows は結果の行（結果画面の 4 行 × 2 列と同じ並べ方）。行の幅は 余白 + 順位 + 隙間 + 丸 + 余白。
 * fadedAlpha は、順位なし・失格の丸の不透明度。
 */
export const VIDEO_LAYOUT = {
  unitWidthRatio: 1.7,
  dots: { radius: 0.025, gap: 0.012, margin: 0.03, edgeRatio: 0.12 },
  panel: { padX: 0.05, padY: 0.035, corner: 0.045, titleSize: 0.075, titleGap: 0.025 },
  rows: { perColumn: 4, height: 0.088, gap: 0.014, columnGap: 0.035, padX: 0.025, corner: 0.025, rankSize: 0.062, rankWidth: 0.05, dotGap: 0.02, dotRadius: 0.03, dotEdgeRatio: 0.1 },
  fadedAlpha: 0.55,
} as const;
export const START_POS = { x: 80, y: 3 };
export const GOAL_DROP = 18;
export const DEFAULT_SIZES = {
  rect: { w: 2, h: 0.25 }, circle: { w: 0.6, h: 0.6 }, triangle: { w: 1, h: 0.8 },
  spring: { w: 0.8, h: 0.5 }, cannon: { w: 1.2, h: 0.5 }, fan: { w: 0.6, h: 1 },
  start: { w: 4.8, h: 0.8 }, goal: { w: 3, h: 0.6 },
} as const;
export const ELLIPSE_SEGMENTS = 32;
export const BALL_EPSILON = 1e-9;
/**
 * 描画の見た目の数値（render/ が使う。色は render/textures.ts）。
 * px は画面の CSS px、u は世界の長さ、単位のない小数は部品の幅・高さに対する割合、alpha は不透明度。
 */
export const LOOK = {
  outlinePx: 1.5,
  warnPx: 24,
  previewAlpha: 0.8,
  rejectedPx: 2.5,
  grid: { dotPx: 2, linePx: 1 },
  wood: { tilePx: 16, tileU: 0.25, stripeRatio: 0.25 },
  nail: { minPx: 4, radiusU: 0.12, innerRatio: 0.4 },
  spring: { plate: 0.2, base: 0.2, coils: 3, amplitude: 0.35, plateCorner: 0.3, coilPx: 2 },
  cannon: { corner: 0.3, muzzleInset: 0.15, muzzleWidth: 0.12, muzzleHeight: 0.38, hub: 0.32, hubGap: 0.04, shake: 0.04, shakeHz: 14 },
  fan: { corner: 0.15, rotor: 0.42, blades: 4, blade: 0.8, bladeGap: 0.2, windRows: [-0.3, 0, 0.3], windDash: [0.3, 0.25], windPx: 1.5, windAlpha: 0.8 },
  marker: { corner: 0.15, iconU: 1, iconMinPx: 12 },
  marble: { minPx: 3, edgeRatio: 0.12, edgeMinPx: 1, streakRadius: 0.55, streakSweep: 0.8 * Math.PI, streakWidth: 0.28 },
  trail: { alpha: 0.4, shrink: 0.5 },
  /** カウントダウンの数字の縁取りの太さ（数字の大きさに対する割合）。 */
  countdown: { outlineRatio: 0.1 },
  selection: { dash: [4, 3], linePx: 1.5, cornerPx: 10, rotateRadiusPx: 12, trashRadiusPx: 14, iconPx: 16, nailRingGapPx: 3, nailRingPx: 3 },
} as const;
