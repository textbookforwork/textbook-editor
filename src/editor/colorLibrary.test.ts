import { describe, expect, it } from 'vitest';
import { addToPalette, emptyPalette, normalizeColor, recentColors, sameColor, seedShort } from './colorLibrary';

const addAll = (colors: string[]) =>
  colors.reduce((p, c) => addToPalette(p, 'normal', c), emptyPalette('normal'));

describe('顏色庫', () => {
  it('一開始全空', () => {
    expect(emptyPalette('normal').slots).toEqual([null, null, null, null, null]);
    expect(emptyPalette('light').slots).toHaveLength(4);
  });

  it('依序填進空格，最近新增記在 last', () => {
    const p = addAll(['#f0b64d', '#e8737f']);
    expect(p.slots).toEqual(['#F0B64D', '#E8737F', null, null, null]);
    expect(p.last).toBe(1);
  });

  it('填滿後從第一格開始替換最舊的（FigJam：F 取代 A）', () => {
    const p = addAll(['#AAAAA1', '#AAAAA2', '#AAAAA3', '#AAAAA4', '#AAAAA5', '#AAAAA6']);
    expect(p.slots).toEqual(['#AAAAA6', '#AAAAA2', '#AAAAA3', '#AAAAA4', '#AAAAA5']);
    expect(p.last).toBe(0);
    expect(addToPalette(p, 'normal', '#AAAAA7').slots[1]).toBe('#AAAAA7');
  });

  it('重複的顏色不佔新格，只把它記成最近新增', () => {
    const p = addAll(['#F0B64D', '#E8737F', '#f0b64d']);
    expect(p.slots).toEqual(['#F0B64D', '#E8737F', null, null, null]);
    expect(p.last).toBe(0);
    expect(p.next).toBe(2);
  });

  it('跟固定色一樣的不記', () => {
    expect(addAll(['#ffffff', '#1a1a1a', '#6A6A6A']).slots.every((s) => s === null)).toBe(true);
    // 淡色只固定白，灰可以記
    expect(addToPalette(emptyPalette('light'), 'light', '#6A6A6A').slots[0]).toBe('#6A6A6A');
  });

  it('舊版的墨色跟現在的黑算同一色', () => {
    expect(sameColor('#1A1917', '#1a1a1a')).toBe(true);
    expect(normalizeColor('#abc')).toBe('#AABBCC');
    expect(sameColor(null, null)).toBe(true);
    expect(sameColor(null, '#FFFFFF')).toBe(false);
  });
});

describe('只露最近新增的一格（表格框線）', () => {
  it('露最近新增的，重複選到也算', () => {
    expect(recentColors(addAll(['#111111', '#222222']), 1)).toEqual(['#222222']);
    expect(recentColors(addAll(['#111111', '#222222', '#111111']), 1)).toEqual(['#111111']);
    expect(recentColors(emptyPalette('normal'), 1)).toEqual([null]);
  });
});

describe('圖形與表格的字：短排 3 格', () => {
  const A = '#AA0000', B = '#BB0000', C = '#CC0000', D = '#DD0000', E = '#EE0000';
  const steps = (colors: string[]) => {
    let p = emptyPalette('short');
    return colors.map((c) => (p = addToPalette(p, 'normal', c)).slots);
  };

  it('依序填、滿了從第一格換：A → AB → ABC → DBC → DEC', () => {
    expect(steps([A, B, C, D, E])).toEqual([
      [A, null, null],
      [A, B, null],
      [A, B, C],
      [D, B, C],
      [D, E, C],
    ]);
  });

  it('已經在的顏色再選一次，不換位置也不佔格', () => {
    expect(steps([A, B, A, C]).at(-1)).toEqual([A, B, C]);
  });

  it('舊存檔沒有短排：拿一般色最近的 3 色照先後填進去', () => {
    const normal = addAll([A, B, C, D]);
    expect(seedShort(normal).slots).toEqual([B, C, D]);
    expect(seedShort(normal).next).toBe(0);
  });
});
