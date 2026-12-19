import { COPY } from '../app/copy';
import { VIDEO, VIDEO_LAYOUT } from '../config';
import type { RaceResultEntry } from '../sim/raceSim';
import { boldFont, COLORS } from './textures';

const TAU = 2 * Math.PI;

/** 動画に重ねるもの。finished はゴールした順のマーブルの色、result は結果（出すまでは null）。 */
export interface VideoOverlay {
  finished: string[];
  result: RaceResultEntry[] | null;
}

/**
 * 動画の 1 フレームを描く（DES-21, REQ-RAC-13）。レースの canvas を size に縮小して写し、上辺にゴールした順の色の丸を並べ、
 * 形（縦横比）が動画と 5% を超えて違う横長の canvas（Android のブラウザで全画面を抜けた・入ったときなど）は、伸ばさずに
 * 動画の中に収め、余白を黒く塗る。
 * 結果が出ていれば暗い幕と結果（「けっか」と、entries の順の行）を重ねる。長さはすべて動画の単位（layoutUnit）に対する割合（VIDEO_LAYOUT）。
 * カウントダウンの数字はレースの canvas に描かれているので、ここでは描かない。
 */
export function drawVideoFrame(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource & { width: number; height: number },
  size: { width: number; height: number },
  overlay: VideoOverlay,
): void {
  const aspect = source.width / source.height / (size.width / size.height);
  if (Math.abs(aspect - 1) <= VIDEO.aspectTolerance) {
    ctx.drawImage(source, 0, 0, size.width, size.height);
  } else {
    const scale = Math.min(size.width / source.width, size.height / source.height);
    const w = source.width * scale;
    const h = source.height * scale;
    ctx.fillStyle = COLORS.videoBars;
    ctx.fillRect(0, 0, size.width, size.height);
    ctx.drawImage(source, (size.width - w) / 2, (size.height - h) / 2, w, h);
  }
  drawFinishedDots(ctx, overlay.finished, layoutUnit(size));
  if (overlay.result !== null) drawResult(ctx, overlay.result, size);
}

/**
 * 絵の長さの基準（DES-21）。横長の動画は高さ。縦長の動画は高さを基準にすると丸の列と結果の板が幅からはみ出すので、
 * 幅の unitWidthRatio 倍で頭打ちにする（横長では min が高さになり、今までの値と変わらない）。
 */
function layoutUnit(size: { width: number; height: number }): number {
  return Math.min(size.height, VIDEO_LAYOUT.unitWidthRatio * size.width);
}

/** 上辺の左から、ゴールした順に色の丸を並べる。unit は layoutUnit。 */
function drawFinishedDots(ctx: CanvasRenderingContext2D, colors: string[], unit: number): void {
  if (colors.length === 0) return;
  const { radius, gap, margin, edgeRatio } = VIDEO_LAYOUT.dots;
  const r = radius * unit;
  const y = margin * unit + r;
  ctx.save();
  ctx.strokeStyle = COLORS.marbleEdge;
  ctx.lineWidth = 2 * r * edgeRatio;
  colors.forEach((color, i) => {
    ctx.beginPath();
    ctx.arc(margin * unit + r + i * (2 * r + gap * unit), y, r, 0, TAU);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.stroke();
  });
  ctx.restore();
}

/** 暗い幕、白い板、「けっか」、結果の行（縦に perColumn 行ずつ、左の列から）。結果画面（src/app/resultOverlay.ts）と同じ見た目。 */
function drawResult(ctx: CanvasRenderingContext2D, entries: RaceResultEntry[], size: { width: number; height: number }): void {
  const { width, height } = size;
  const unit = layoutUnit(size);
  const { panel, rows } = VIDEO_LAYOUT;
  const px = (ratio: number): number => ratio * unit;

  const rowWidth = 2 * px(rows.padX) + px(rows.rankWidth) + px(rows.dotGap) + 2 * px(rows.dotRadius);
  const columns = Math.max(1, Math.ceil(entries.length / rows.perColumn));
  const lines = Math.min(entries.length, rows.perColumn);
  const listWidth = columns * rowWidth + (columns - 1) * px(rows.columnGap);
  const listHeight = lines * px(rows.height) + Math.max(0, lines - 1) * px(rows.gap);
  const panelWidth = 2 * px(panel.padX) + listWidth;
  const panelHeight = 2 * px(panel.padY) + px(panel.titleSize) + px(panel.titleGap) + listHeight;
  const panelX = (width - panelWidth) / 2;
  const panelY = (height - panelHeight) / 2;

  ctx.save();
  ctx.fillStyle = COLORS.videoBackdrop;
  ctx.fillRect(0, 0, width, height);

  ctx.beginPath();
  ctx.roundRect(panelX, panelY, panelWidth, panelHeight, px(panel.corner));
  ctx.fillStyle = COLORS.resultPanel;
  ctx.fill();

  ctx.fillStyle = COLORS.resultText;
  ctx.font = boldFont(px(panel.titleSize));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(COPY.result, width / 2, panelY + px(panel.padY) + px(panel.titleSize) / 2);

  const listX = panelX + px(panel.padX);
  const listY = panelY + px(panel.padY) + px(panel.titleSize) + px(panel.titleGap);
  entries.forEach((entry, i) => {
    const x = listX + Math.floor(i / rows.perColumn) * (rowWidth + px(rows.columnGap));
    const y = listY + (i % rows.perColumn) * (px(rows.height) + px(rows.gap));
    drawRow(ctx, entry, x, y, rowWidth, unit);
  });
  ctx.restore();
}

/** 結果の 1 行: 背景、ゴールした順位の数字（順位なし・失格は数字なし）、マーブルの色の丸。順位なし・失格は灰色の行で、丸は薄い。 */
function drawRow(ctx: CanvasRenderingContext2D, entry: RaceResultEntry, x: number, y: number, width: number, unit: number): void {
  const { rows, fadedAlpha } = VIDEO_LAYOUT;
  const px = (ratio: number): number => ratio * unit;
  const finished = entry.status === 'finished' && entry.rank !== null;
  const centerY = y + px(rows.height) / 2;

  ctx.beginPath();
  ctx.roundRect(x, y, width, px(rows.height), px(rows.corner));
  ctx.fillStyle = finished ? COLORS.resultRow : COLORS.resultRowOut;
  ctx.fill();

  const rankRight = x + px(rows.padX) + px(rows.rankWidth);
  if (finished) {
    ctx.fillStyle = COLORS.resultText;
    ctx.font = boldFont(px(rows.rankSize));
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(entry.rank), rankRight, centerY);
  }

  ctx.globalAlpha = finished ? 1 : fadedAlpha;
  ctx.beginPath();
  ctx.arc(rankRight + px(rows.dotGap) + px(rows.dotRadius), centerY, px(rows.dotRadius), 0, TAU);
  ctx.fillStyle = entry.color;
  ctx.fill();
  ctx.strokeStyle = COLORS.resultDotEdge;
  ctx.lineWidth = 2 * px(rows.dotRadius) * rows.dotEdgeRatio;
  ctx.stroke();
  ctx.globalAlpha = 1;
}
