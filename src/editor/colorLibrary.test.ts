import { describe, expect, it } from 'vitest';
import { addToPalette, emptyPalette, normalizeColor, sameColor } from './colorLibrary';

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
