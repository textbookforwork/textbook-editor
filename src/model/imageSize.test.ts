import { beforeEach, describe, expect, it } from 'vitest';
import { applyAction } from './reducer';
import { emptyDoc, makeColumn, makeRow, makeText } from './document';
import { blockBox, imageBoxRatio } from './blockSizing';
import { legacyImageBoxToCrop } from './imageSize';
import { COLUMN_GAP, contentBox } from './pageSize';
import { newId, resetIds } from './ids';
import type { Doc, ImageBlock, Row } from './types';

beforeEach(resetIds);

const box = contentBox({ aspectRatio: '4:3' });
const W = box.width;
const H = box.height;

const image = (extra: Partial<ImageBlock> = {}): ImageBlock => ({
  id: newId('blk'), type: 'image', assetId: null, alt: '', caption: '', aspectRatio: 1.5, popups: [], ...extra,
});
const docWith = (...rows: Row[]): Doc => ({ ...emptyDoc(), rows });
const imageIn = (doc: Doc, id: string): ImageBlock =>
  doc.rows.flatMap((r) => r.columns.flatMap((c) => c.blocks)).find((b) => b.id === id) as ImageBlock;
/** 這張圖在第幾列第幾欄畫出來多寬（inline 軸）。 */
const shownWidth = (doc: Doc, id: string): number => {
  for (const row of doc.rows) {
    const usable = W - COLUMN_GAP * (row.columns.length - 1);
    for (const col of row.columns) {
      const b = col.blocks.find((x) => x.id === id);
      if (b) return blockBox(b, { inlineSize: (usable * col.widthPct) / 100, maxBlockSize: H, vertical: false })!.inlineSize;
    }
  }
  throw new Error('找不到');
};

describe('拉寬、壓扁', () => {
  it('框照老師拉的比例，圖整張塞進去', () => {
    const b = image({ widthPct: 50, boxRatio: 3 });
    const r = blockBox(b, { inlineSize: 600, maxBlockSize: H, vertical: false })!;
    expect(r.inlineSize).toBeCloseTo(300);
    expect(r.blockSize).toBeCloseTo(100);
  });

  it('頁高不夠時整張等比縮，比例不變（不裁）', () => {
    const b = image({ widthPct: 100, boxRatio: 0.5 });
    const r = blockBox(b, { inlineSize: 800, maxBlockSize: 600, vertical: false })!;
    expect(r.blockSize).toBeCloseTo(600);
    expect(r.inlineSize / r.blockSize).toBeCloseTo(0.5);
  });

  it('沒拉過就照圖本身（含裁切）的比例', () => {
    expect(imageBoxRatio(image())).toBeCloseTo(1.5);
    expect(imageBoxRatio(image({ crop: { x: 0, y: 0, w: 0.5, h: 1 } }))).toBeCloseTo(0.75);
  });

  it('resizeBlock：沒帶 boxRatio 不動，null 清掉', () => {
    const img = image({ widthPct: 40, boxRatio: 2 });
    let doc = docWith(makeRow([img]));
    doc = applyAction(doc, { type: 'resizeBlock', blockId: img.id, widthPct: 60 });
    expect(imageIn(doc, img.id)).toMatchObject({ widthPct: 60, boxRatio: 2 });
    doc = applyAction(doc, { type: 'resizeBlock', blockId: img.id, widthPct: 60, boxRatio: null });
    expect('boxRatio' in imageIn(doc, img.id)).toBe(false);
  });
});

describe('搬到別的位置：盡量維持原本的大小', () => {
  it('從兩欄拆出來自成一列：維持原本的寬，不放大成滿版', () => {
    const img = image({ widthPct: 100 });
    const row: Row = { id: newId('row'), breakBefore: false, columns: [makeColumn([makeText('字')], 50), makeColumn([img], 50)] };
    const doc = docWith(row);
    const before = shownWidth(doc, img.id);
    const col = row.columns[1];
    const next = applyAction(doc, { type: 'moveColumn', rowId: row.id, columnId: col.id, target: { mode: 'row', index: 1 } });
    expect(shownWidth(next, img.id)).toBeCloseTo(before);
  });

  it('併到窄欄裡放不下：等比縮到剛好塞滿欄寬', () => {
    const img = image({ widthPct: 90 });
    const a = makeRow([makeText('字')]);
    const b = makeRow([img]);
    const doc = docWith(a, b);
    const next = applyAction(doc, { type: 'moveRow', rowId: b.id, target: { mode: 'column', rowId: a.id, side: 'right' } });
    expect(imageIn(next, img.id).widthPct).toBe(100);
  });

  it('併到欄裡放得下：大小不變', () => {
    const img = image({ widthPct: 30 });
    const a = makeRow([makeText('字')]);
    const b = makeRow([img]);
    const doc = docWith(a, b);
    const before = shownWidth(doc, img.id);
    const next = applyAction(doc, { type: 'moveRow', rowId: b.id, target: { mode: 'column', rowId: a.id, side: 'right' } });
    expect(shownWidth(next, img.id)).toBeCloseTo(before);
  });

  it('拉寬、壓扁過的圖搬過去還是同一個形狀', () => {
    const img = image({ widthPct: 90, boxRatio: 3 });
    const a = makeRow([makeText('字')]);
    const b = makeRow([img]);
    const next = applyAction(docWith(a, b), { type: 'moveRow', rowId: b.id, target: { mode: 'column', rowId: a.id, side: 'right' } });
    expect(imageIn(next, img.id).boxRatio).toBe(3);
  });
});

describe('舊存檔：固定框高轉成等效的裁切', () => {
  it('畫面大小不變、比例由裁切決定', () => {
    // 3:2 的圖，框拉成跟欄一樣寬、高 200：框比圖扁，上下被裁掉
    const img = image({ widthPct: 50, blockSize: 200 });
    const doc = docWith(makeRow([img]));
    const ctx = { inlineSize: W, maxBlockSize: H, vertical: false };
    const old = blockBox(img, ctx)!;
    const next = imageIn(legacyImageBoxToCrop(doc), img.id);
    expect(next.blockSize).toBeUndefined();
    expect(next.crop!.w).toBeCloseTo(1);
    expect(next.crop!.y).toBeGreaterThan(0);
    const now = blockBox(next, ctx)!;
    expect(now.inlineSize).toBeCloseTo(old.inlineSize);
    expect(now.blockSize).toBeCloseTo(old.blockSize);
  });

  it('框比圖高：左右裁，置中', () => {
    const img = image({ widthPct: 30, blockSize: 400 });
    const next = imageIn(legacyImageBoxToCrop(docWith(makeRow([img]))), img.id);
    expect(next.crop!.h).toBeCloseTo(1);
    expect(next.crop!.x + next.crop!.w / 2).toBeCloseTo(0.5);
  });

  it('沒有舊框高的文件原封不動', () => {
    const doc = docWith(makeRow([image({ widthPct: 50 })]));
    expect(legacyImageBoxToCrop(doc)).toBe(doc);
  });
});
