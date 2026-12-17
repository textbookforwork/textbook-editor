import { blockBox, imageRatio, type SizingContext } from './blockSizing';
import { COLUMN_GAP, contentBox } from './pageSize';
import type { Doc, ImageBlock, Row } from './types';

/**
 * 圖片在版面上的大小，跟「它在哪一欄」有關的兩件事：
 *   一、移到別的列、別的欄時，盡量維持原本的大小，放不下才等比縮到剛好塞進欄寬。
 *   二、舊存檔用固定的框高存拉過邊的圖（圖在框裡裁成填滿），讀進來時轉成等效的裁切。
 *
 * 兩件事都要知道「這一欄有多寬」，那是跟著整本設定（頁面比例、直橫排）與這一列的分欄算的，
 * 跟 paginate、RowView 用同一條算式。
 */

/** 這一本書每一欄的尺寸環境。 */
function sizingFor(doc: Doc, row: Row, columnIndex: number): SizingContext {
  const box = contentBox(doc.settings);
  const vertical = doc.settings.writingMode === 'vertical';
  const contentInline = vertical ? box.height : box.width;
  const contentBlock = vertical ? box.width : box.height;
  const gaps = COLUMN_GAP * (row.columns.length - 1);
  return {
    inlineSize: ((contentInline - gaps) * row.columns[columnIndex].widthPct) / 100,
    maxBlockSize: contentBlock,
    vertical,
  };
}

/** 每一張圖所在那一欄的尺寸環境，用 id 查。 */
function imageSizing(doc: Doc): Map<string, { block: ImageBlock; ctx: SizingContext }> {
  const out = new Map<string, { block: ImageBlock; ctx: SizingContext }>();
  for (const row of doc.rows) {
    row.columns.forEach((col, ci) => {
      for (const b of col.blocks) {
        if (b.type === 'image') out.set(b.id, { block: b, ctx: sizingFor(doc, row, ci) });
      }
    });
  }
  return out;
}

function mapImages(doc: Doc, fn: (b: ImageBlock) => ImageBlock): Doc {
  let touched = false;
  const rows = doc.rows.map((row) => {
    let rowTouched = false;
    const columns = row.columns.map((col) => {
      let colTouched = false;
      const blocks = col.blocks.map((b) => {
        if (b.type !== 'image') return b;
        const next = fn(b);
        if (next !== b) colTouched = true;
        return next;
      });
      if (!colTouched) return col;
      rowTouched = true;
      return { ...col, blocks };
    });
    if (!rowTouched) return row;
    touched = true;
    return { ...row, columns };
  });
  return touched ? { ...doc, rows } : doc;
}

/**
 * 搬過的圖維持搬之前畫出來的大小（inline 軸）。新的那一欄比較窄、放不下，就等比縮到剛好塞滿欄寬。
 * 只動搬的那幾張；同一列被擠窄的其他元件照舊跟著欄寬縮放（那屬於分欄的決定，跟搬家無關）。
 * 框的比例（boxRatio）不動，所以拉寬、壓扁過的圖搬過去還是一樣的形狀，不會被裁。
 */
export function keepMovedImageSizes(before: Doc, after: Doc, movedIds: Set<string>): Doc {
  if (movedIds.size === 0) return after;
  const was = imageSizing(before);
  const now = imageSizing(after);
  return mapImages(after, (b) => {
    if (!movedIds.has(b.id)) return b;
    const prev = was.get(b.id);
    const next = now.get(b.id);
    if (!prev || !next) return b;
    // 欄寬沒變（例如整列搬到別處、分欄照舊）就不必算
    if (Math.abs(prev.ctx.inlineSize - next.ctx.inlineSize) < 0.5) return b;
    const shown = blockBox(prev.block, prev.ctx)?.inlineSize;
    if (!shown || next.ctx.inlineSize <= 0) return b;
    const widthPct = Math.max(10, Math.min(100, (shown / next.ctx.inlineSize) * 100));
    return b.widthPct !== undefined && Math.abs(b.widthPct - widthPct) < 0.01 ? b : { ...b, widthPct };
  });
}

/**
 * 舊存檔：拉過邊的圖存的是框高（blockSize），圖在框裡裁成填滿、置中。
 * 現在縮放與裁切分開，拉邊改成拉伸，所以讀檔時把那個「看不見的裁切」轉成真的裁切：
 * 畫面上長得一模一樣，之後在裁切模式裡也看得到、改得了。
 */
export function legacyImageBoxToCrop(doc: Doc): Doc {
  if (!doc.rows.some((r) => r.columns.some((c) => c.blocks.some((b) => b.type === 'image' && b.blockSize != null)))) {
    return doc;
  }
  const sizing = imageSizing(doc);
  return mapImages(doc, (b) => {
    if (b.blockSize == null) return b;
    const ctx = sizing.get(b.id)?.ctx;
    const { blockSize: _drop, ...rest } = b;
    if (!ctx) return rest;
    const box = blockBox(b, ctx);
    if (!box || box.inlineSize <= 0 || box.blockSize <= 0) return rest;
    // 框的實體比例
    const boxRatio = ctx.vertical ? box.blockSize / box.inlineSize : box.inlineSize / box.blockSize;
    // 圖本身（含原本的裁切）的比例；cover＝短邊撐滿、長邊置中裁掉
    const base = b.crop ?? { x: 0, y: 0, w: 1, h: 1 };
    const ratio = imageRatio(b);
    const crop =
      boxRatio > ratio
        ? // 框比較寬：上下裁
          { x: base.x, w: base.w, h: base.h * (ratio / boxRatio), y: base.y + (base.h - base.h * (ratio / boxRatio)) / 2 }
        : // 框比較高：左右裁
          { y: base.y, h: base.h, w: base.w * (boxRatio / ratio), x: base.x + (base.w - base.w * (boxRatio / ratio)) / 2 };
    // 原本是老師拉過的大小：照舊放寬到整頁的上限（沒設 widthPct 的話預設只能佔頁面的 45%）
    return { ...rest, crop, widthPct: rest.widthPct ?? 100 };
  });
}
