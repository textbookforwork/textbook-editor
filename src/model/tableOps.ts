import { newId } from './ids';
import { tableColWidths } from './blockSizing';
import { lengthOf } from './spans';
import type { InlineSpan, TableBlock, TableCellText, TablePreset } from './types';

/**
 * 表格的結構操作：加減欄列、調順序、換樣式。
 *
 * 全部是純函式，回傳新的 TableBlock，交給 patchBlock 寫回。
 * 放在 model 而不是元件裡，是因為每一個操作都要同時搬四樣東西——
 * cells、colWidths／rowHeights、cellBg 與 cellText 的鍵——漏一樣，格子的底色或字的樣式就會跑到別格。
 * 純函式才測得到這件事。
 */

/** 快速樣式的清單與名字。順序就是面板上的順序。 */
export const TABLE_PRESETS: { key: TablePreset; label: string }[] = [
  { key: 'plain', label: '白底黑框' },
  { key: 'header', label: '表頭淡灰' },
  { key: 'zebra', label: '斑馬紋' },
  { key: 'borderless', label: '無框線' },
];

/** 面板上一次能拖選的最大尺寸。再大的表格一頁也裝不下。 */
export const TABLE_PICK_MAX = 8;
/** 新表格的預設大小（Figma：3 列 × 4 欄）。 */
export const TABLE_DEFAULT = { rows: 3, cols: 4 };

/** 一張新的空白表格。白底黑框，沒有表頭——老師自己填的表不一定有表頭。 */
export function newTable(rows = TABLE_DEFAULT.rows, cols = TABLE_DEFAULT.cols): TableBlock {
  return {
    id: newId('blk'),
    type: 'table',
    rows,
    cols,
    cells: Array.from({ length: rows }, () => Array.from({ length: cols }, () => '')),
    hasHeader: false,
    preset: 'plain',
    popups: [],
  };
}

export const key = (r: number, c: number) => `${r},${c}`;
const parse = (k: string): [number, number] => {
  const [r, c] = k.split(',').map(Number);
  return [r, c];
};

type CellMap = (r: number, c: number) => [number, number] | null;

/** 把「列,欄」鍵的表依格子的新位置重算。回傳 null 的格子就是被刪掉的。 */
function remapKeys<T>(table: Record<string, T> | undefined, map: CellMap): Record<string, T> | undefined {
  if (!table) return undefined;
  const next: Record<string, T> = {};
  for (const [k, v] of Object.entries(table)) {
    const [r, c] = parse(k);
    const to = map(r, c);
    if (to) next[key(to[0], to[1])] = v;
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

/** 格子搬家時，底色與字的樣式一起搬。 */
const remapCells = (block: TableBlock, map: CellMap) => ({
  cellBg: remapKeys(block.cellBg, map),
  cellText: remapKeys(block.cellText, map),
});

/** 補齊 cells 的形狀：md 匯入的表格每列長度可能不一，先補成方的再操作。 */
export function squareCells(block: TableBlock): string[][] {
  return Array.from({ length: block.rows }, (_, r) =>
    Array.from({ length: block.cols }, (_, c) => block.cells[r]?.[c] ?? '')
  );
}

/** 改一格的文字（純文字，原本的行內樣式一起清掉；字級、行距、對齊留著）。 */
export function setCell(block: TableBlock, r: number, c: number, text: string): TableBlock {
  return setCellSpans(block, r, c, text ? [{ text }] : []);
}

// ── 格子裡的字（2026-12-18：跟段落一樣可以選字加樣式，字級、行距、對齊一格一格設） ──

/** 一格的字。有行內樣式就讀 cellText，沒有就把 cells 的純文字當成一段。 */
export function cellSpansOf(block: TableBlock, r: number, c: number): InlineSpan[] {
  const own = block.cellText?.[key(r, c)]?.spans;
  if (own) return own;
  const text = block.cells[r]?.[c] ?? '';
  return text ? [{ text }] : [];
}

/** 有沒有任何行內樣式。全是素字就不存 spans，cells 的純文字就夠了。 */
const styled = (spans: InlineSpan[]) => spans.some((s) => Object.keys(s).some((k) => k !== 'text'));

/** 一格的文字設定改完之後收乾淨：空的欄位拿掉，整格沒設定就拿掉鍵。 */
function writeCellText(block: TableBlock, k: string, next: TableCellText): TableBlock {
  const clean = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined)) as TableCellText;
  const table = { ...block.cellText };
  if (Object.keys(clean).length > 0) table[k] = clean;
  else delete table[k];
  return { ...block, cellText: Object.keys(table).length > 0 ? table : undefined };
}

/**
 * 寫回一格的字。cells 一律同步存純文字（md、搜尋、舊的讀法都看它），
 * 有行內樣式才另外存 spans。打字時游標前的零寬空白（空格子撐高度用的）不收。
 */
export function setCellSpans(block: TableBlock, r: number, c: number, spans: InlineSpan[]): TableBlock {
  const clean = spans
    .map((s) => (s.text.includes('\u200B') ? { ...s, text: s.text.replace(/\u200B/g, '') } : s))
    .filter((s) => s.text || s.footnoteRef);
  const text = clean.map((s) => s.text).join('');
  const cells = squareCells(block);
  cells[r] = cells[r].slice();
  cells[r][c] = text;
  const k = key(r, c);
  const own = block.cellText?.[k];
  const next = writeCellText({ ...block, cells }, k, { ...own, spans: styled(clean) && lengthOf(clean) > 0 ? clean : undefined });
  const same =
    block.cells[r]?.[c] === text && JSON.stringify(own?.spans) === JSON.stringify(next.cellText?.[k]?.spans);
  return same ? block : next;
}

/** 改幾格的字級、行距、對齊。值給 undefined 就是回到預設。 */
export function patchCellText(
  block: TableBlock,
  targets: [number, number][],
  patch: Omit<TableCellText, 'spans'>
): TableBlock {
  let next = block;
  for (const [r, c] of targets) {
    const k = key(r, c);
    next = writeCellText(next, k, { ...next.cellText?.[k], ...patch });
  }
  return next;
}

/** 一整欄或一整列的格子位置。 */
export function lineCells(block: TableBlock, kind: 'col' | 'row', index: number): [number, number][] {
  return kind === 'col'
    ? Array.from({ length: block.rows }, (_, r) => [r, index] as [number, number])
    : Array.from({ length: block.cols }, (_, c) => [index, c] as [number, number]);
}

/**
 * 在第 at 欄的位置插入一欄（at＝cols 就是加在最後）。
 * 新欄的寬從其他欄平均分出來，老師調過的比例關係保留。
 */
export function insertCol(block: TableBlock, at: number): TableBlock {
  const cells = squareCells(block).map((row) => [...row.slice(0, at), '', ...row.slice(at)]);
  const widths = tableColWidths(block);
  const share = 100 / (block.cols + 1);
  const scaled = widths.map((w) => (w * (100 - share)) / 100);
  const colWidths = [...scaled.slice(0, at), share, ...scaled.slice(at)];
  return {
    ...block,
    cols: block.cols + 1,
    cells,
    colWidths,
    ...remapCells(block, (r, c) => [r, c >= at ? c + 1 : c]),
  };
}

/** 刪第 at 欄。只剩一欄時不刪——表格至少要有一格。 */
export function deleteCol(block: TableBlock, at: number): TableBlock {
  if (block.cols <= 1) return block;
  const cells = squareCells(block).map((row) => row.filter((_, c) => c !== at));
  const widths = tableColWidths(block).filter((_, c) => c !== at);
  return {
    ...block,
    cols: block.cols - 1,
    cells,
    colWidths: widths,
    ...remapCells(block, (r, c) => (c === at ? null : [r, c > at ? c - 1 : c])),
  };
}

/** 把第 from 欄搬到第 to 欄的位置。 */
export function moveCol(block: TableBlock, from: number, to: number): TableBlock {
  if (from === to || from < 0 || to < 0 || from >= block.cols || to >= block.cols) return block;
  const order = Array.from({ length: block.cols }, (_, i) => i);
  order.splice(from, 1);
  order.splice(to, 0, from);
  const cells = squareCells(block).map((row) => order.map((c) => row[c]));
  const widths = tableColWidths(block);
  // 舊位置 → 新位置
  const pos = new Map(order.map((old, i) => [old, i]));
  return {
    ...block,
    cells,
    colWidths: order.map((c) => widths[c]),
    ...remapCells(block, (r, c) => [r, pos.get(c)!]),
  };
}

/** 在第 at 列的位置插入一列（at＝rows 就是加在最後）。 */
export function insertRow(block: TableBlock, at: number): TableBlock {
  const cells = squareCells(block);
  cells.splice(at, 0, Array.from({ length: block.cols }, () => ''));
  // 新列用預設高度（存 0）
  const heights = block.rowHeights
    ? normalizeHeights([...block.rowHeights.slice(0, at), 0, ...block.rowHeights.slice(at)], block.rows + 1)
    : undefined;
  return {
    ...block,
    rows: block.rows + 1,
    cells,
    rowHeights: heights,
    ...remapCells(block, (r, c) => [r >= at ? r + 1 : r, c]),
  };
}

/** 刪第 at 列。只剩一列時不刪。 */
export function deleteRow(block: TableBlock, at: number): TableBlock {
  if (block.rows <= 1) return block;
  const cells = squareCells(block).filter((_, r) => r !== at);
  const heights = block.rowHeights?.filter((_, r) => r !== at);
  return {
    ...block,
    rows: block.rows - 1,
    cells,
    rowHeights: heights,
    ...remapCells(block, (r, c) => (r === at ? null : [r > at ? r - 1 : r, c])),
  };
}

/** 把第 from 列搬到第 to 列的位置。 */
export function moveRow(block: TableBlock, from: number, to: number): TableBlock {
  if (from === to || from < 0 || to < 0 || from >= block.rows || to >= block.rows) return block;
  const order = Array.from({ length: block.rows }, (_, i) => i);
  order.splice(from, 1);
  order.splice(to, 0, from);
  const square = squareCells(block);
  const pos = new Map(order.map((old, i) => [old, i]));
  return {
    ...block,
    cells: order.map((r) => square[r]),
    rowHeights: block.rowHeights ? order.map((r) => block.rowHeights![r]) : undefined,
    ...remapCells(block, (r, c) => [pos.get(r)!, c]),
  };
}

/**
 * rowHeights 裡沒設的列存 0（表示「用預設」）。全部都是 0 就整個拿掉，
 * 免得資料裡留一串沒有意義的零。
 */
function normalizeHeights(heights: (number | undefined)[], rows: number): number[] | undefined {
  const out = Array.from({ length: rows }, (_, i) => heights[i] || 0);
  return out.some((h) => h > 0) ? out : undefined;
}

/** 設某一列的下限高度。 */
export function setRowHeight(block: TableBlock, r: number, height: number): TableBlock {
  const heights = Array.from({ length: block.rows }, (_, i) => block.rowHeights?.[i] ?? 0);
  heights[r] = Math.max(0, Math.round(height));
  return { ...block, rowHeights: normalizeHeights(heights, block.rows) };
}

/** 設全部欄寬（百分比）。呼叫端保證總和 100。 */
export function setColWidths(block: TableBlock, widths: number[]): TableBlock {
  return { ...block, colWidths: widths };
}

/** 設單格底色。null 清掉。 */
export function setCellBg(block: TableBlock, r: number, c: number, color: string | null): TableBlock {
  const next: Record<string, string> = { ...block.cellBg };
  if (color) next[key(r, c)] = color;
  else delete next[key(r, c)];
  return { ...block, cellBg: Object.keys(next).length > 0 ? next : undefined };
}

/**
 * 套用快速樣式。
 *
 * 照 Figma：點了快速樣式之後，單格底色與框線顏色都回到未選取——
 * 快速樣式的意思就是「整張重來」，不是疊在老師調過的顏色上。
 */
export function applyPreset(block: TableBlock, preset: TablePreset): TableBlock {
  return {
    ...block,
    preset,
    cellBg: undefined,
    borderColor: undefined,
    borderWidth: preset === 'borderless' ? 0 : undefined,
  };
}

/** 調整表格尺寸（列數與欄數）。保留已有內容與樣式，新增的補空字串，刪除的欄列被截掉。 */
export function resizeTable(block: TableBlock, newRows: number, newCols: number): TableBlock {
  const targetRows = Math.max(1, newRows);
  const targetCols = Math.max(1, newCols);
  let next = block;
  while (next.rows < targetRows) next = insertRow(next, next.rows);
  while (next.rows > targetRows) next = deleteRow(next, next.rows - 1);
  while (next.cols < targetCols) next = insertCol(next, next.cols);
  while (next.cols > targetCols) next = deleteCol(next, next.cols - 1);
  return next;
}
