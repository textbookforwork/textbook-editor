import type { PageBackground, PageBackgroundFit } from './types';

/** 背景圖在頁面上的位置與大小（頁座標，原點在頁面左上角）。 */
export type BgRect = { x: number; y: number; w: number; h: number };

/** 最小：圖寬是頁寬的 20%，再小就縮成看不到的一個點。 */
export const MIN_WIDTH_OF_PAGE = 0.2;
/** 最大：鋪滿的 4 倍，再大就糊了。 */
export const MAX_SCALE = 4;

/** 剛好鋪滿這一頁時的圖寬（以短邊撐滿，跟 CSS 的 cover 一樣）。 */
function coverWidth(pageW: number, pageH: number, aspect: number): number {
  return Math.max(pageW, pageH * aspect);
}

/** 鋪滿、置中：沒調過的背景圖就是這樣畫的。 */
export function coverRect(pageW: number, pageH: number, aspect: number): BgRect {
  const w = coverWidth(pageW, pageH, aspect);
  const h = w / aspect;
  return { x: (pageW - w) / 2, y: (pageH - h) / 2, w, h };
}

/** 背景圖畫在哪裡。沒調過（或缺比例）回傳 null，由呼叫端照舊鋪滿。 */
export function bgRect(bg: PageBackground, pageW: number, pageH: number): BgRect | null {
  if (!bg.assetId || !bg.fit || !bg.aspectRatio) return null;
  const a = bg.aspectRatio;
  const w = coverWidth(pageW, pageH, a) * bg.fit.scale;
  const h = w / a;
  return { x: bg.fit.x * pageW - w / 2, y: bg.fit.y * pageH - h / 2, w, h };
}

/** 把畫面上的位置換回要存的相對值。跟鋪滿置中幾乎一樣的話不存，讓它照舊鋪滿。 */
export function fitOf(rect: BgRect, pageW: number, pageH: number, aspect: number): PageBackgroundFit | undefined {
  const scale = rect.w / coverWidth(pageW, pageH, aspect);
  const x = (rect.x + rect.w / 2) / pageW;
  const y = (rect.y + rect.h / 2) / pageH;
  const eps = 0.001;
  if (Math.abs(scale - 1) < eps && Math.abs(x - 0.5) < eps && Math.abs(y - 0.5) < eps) return undefined;
  return { scale, x, y };
}

/** 圖寬的上下限（頁座標）。 */
export function widthLimits(pageW: number, pageH: number, aspect: number): { min: number; max: number } {
  return { min: pageW * MIN_WIDTH_OF_PAGE, max: coverWidth(pageW, pageH, aspect) * MAX_SCALE };
}

/**
 * 拖曳移動時貼齊頁邊：圖的左右邊離頁面左右邊在 threshold 以內就吸過去，上下同理。
 * 兩邊都靠近時（圖跟頁一樣寬）挑近的那一邊。
 */
export function snapMove(rect: BgRect, pageW: number, pageH: number, threshold: number): BgRect {
  const pick = (start: number, size: number, edge: number) => {
    const toStart = Math.abs(start);
    const toEnd = Math.abs(start + size - edge);
    if (toStart <= threshold && toStart <= toEnd) return 0;
    if (toEnd <= threshold) return edge - size;
    return start;
  };
  return { ...rect, x: pick(rect.x, rect.w, pageW), y: pick(rect.y, rect.h, pageH) };
}

export type Corner = 'nw' | 'ne' | 'sw' | 'se';

/**
 * 拖角落等比縮放：對角固定不動，拖的那一角跟著指標。
 * 指標的位置（頁座標）換算成圖寬，取橫、直兩個方向較大的那個，角才跟得上手。
 * 拖的那一角靠近頁邊時吸過去，最後夾在上下限內。
 */
export function resizeFromCorner(
  start: BgRect,
  corner: Corner,
  px: number,
  py: number,
  pageW: number,
  pageH: number,
  aspect: number,
  threshold: number
): BgRect {
  const right = corner.includes('e');
  const bottom = corner.includes('s');
  // 固定不動的對角
  const ax = right ? start.x : start.x + start.w;
  const ay = bottom ? start.y : start.y + start.h;
  // 拖的那一角在哪個方向上離對角越遠，圖越大；拖過對角就是最小
  const dx = right ? px - ax : ax - px;
  const dy = bottom ? py - ay : ay - py;
  let w = Math.max(dx, dy * aspect);

  // 吸附：拖的那一角的 x 或 y 靠近頁邊
  const cx = right ? ax + w : ax - w;
  const cy = bottom ? ay + w / aspect : ay - w / aspect;
  const edgeX = [0, pageW].find((e) => Math.abs(cx - e) <= threshold);
  const edgeY = [0, pageH].find((e) => Math.abs(cy - e) <= threshold);
  if (edgeX !== undefined) w = Math.abs(edgeX - ax);
  else if (edgeY !== undefined) w = Math.abs(edgeY - ay) * aspect;

  const { min, max } = widthLimits(pageW, pageH, aspect);
  w = Math.max(min, Math.min(max, w));
  const h = w / aspect;
  return { x: right ? ax : ax - w, y: bottom ? ay : ay - h, w, h };
}

export type Edge = 'n' | 's' | 'e' | 'w';

/**
 * 拖四邊也是等比縮放：拖的那一邊跟著指標，對邊固定不動，另一個方向維持置中。
 * 拖的那一邊靠近頁邊時吸過去，最後夾在上下限內。
 */
export function resizeFromEdge(
  start: BgRect,
  edge: Edge,
  px: number,
  py: number,
  pageW: number,
  pageH: number,
  aspect: number,
  threshold: number
): BgRect {
  const horizontal = edge === 'e' || edge === 'w';
  const { min, max } = widthLimits(pageW, pageH, aspect);
  const snap = (v: number, edges: number[]) => edges.find((e) => Math.abs(v - e) <= threshold) ?? v;

  if (horizontal) {
    // 固定的那一邊
    const ax = edge === 'e' ? start.x : start.x + start.w;
    const moving = snap(px, [0, pageW]);
    const w = Math.max(min, Math.min(max, edge === 'e' ? moving - ax : ax - moving));
    const h = w / aspect;
    const cy = start.y + start.h / 2;
    return { x: edge === 'e' ? ax : ax - w, y: cy - h / 2, w, h };
  }
  const ay = edge === 's' ? start.y : start.y + start.h;
  const moving = snap(py, [0, pageH]);
  const w = Math.max(min, Math.min(max, (edge === 's' ? moving - ay : ay - moving) * aspect));
  const h = w / aspect;
  const cx = start.x + start.w / 2;
  return { x: cx - w / 2, y: edge === 's' ? ay : ay - h, w, h };
}

/** 兩份背景設定是否一樣。設成一樣的不佔一次復原。 */
export function sameBackground(a: PageBackground | null | undefined, b: PageBackground | null | undefined): boolean {
  const fa = a?.fit;
  const fb = b?.fit;
  return (
    (a?.color ?? null) === (b?.color ?? null) &&
    (a?.assetId ?? null) === (b?.assetId ?? null) &&
    (a?.aspectRatio ?? null) === (b?.aspectRatio ?? null) &&
    (fa?.scale ?? null) === (fb?.scale ?? null) &&
    (fa?.x ?? null) === (fb?.x ?? null) &&
    (fa?.y ?? null) === (fb?.y ?? null)
  );
}
