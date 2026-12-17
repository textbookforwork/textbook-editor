import { describe, expect, it } from 'vitest';
import { bgRect, coverRect, fitOf, resizeFromCorner, resizeFromEdge, sameBackground, snapMove } from './pageBackground';

// 4:3 的頁
const W = 1024;
const H = 768;

describe('背景圖的位置與大小', () => {
  it('沒調過就沒有位置（照舊用 cover 鋪滿）', () => {
    expect(bgRect({ assetId: 'a', aspectRatio: 1.5 }, W, H)).toBeNull();
  });

  it('鋪滿置中：以短邊撐滿', () => {
    // 3:2 的圖放進 4:3 的頁：高撐滿，左右各超出一截
    const r = coverRect(W, H, 1.5);
    expect(r.h).toBeCloseTo(H);
    expect(r.w).toBeCloseTo(H * 1.5);
    expect(r.x).toBeCloseTo((W - H * 1.5) / 2);
    expect(r.y).toBeCloseTo(0);
  });

  it('跟鋪滿置中一樣的話不存', () => {
    expect(fitOf(coverRect(W, H, 1.5), W, H, 1.5)).toBeUndefined();
  });

  it('存相對值，換一種頁面大小也拿得回中心點與相對大小', () => {
    const r = { x: 100, y: 50, w: 600, h: 400 };
    const fit = fitOf(r, W, H, 1.5)!;
    expect(bgRect({ assetId: 'a', aspectRatio: 1.5, fit }, W, H)).toMatchObject({
      x: expect.closeTo(100),
      y: expect.closeTo(50),
      w: expect.closeTo(600),
    });
    // 頁面變寬（流式排版的寬螢幕）：中心點還在同一個比例位置
    const wide = bgRect({ assetId: 'a', aspectRatio: 1.5, fit }, 1600, H)!;
    expect((wide.x + wide.w / 2) / 1600).toBeCloseTo((100 + 300) / W);
  });
});

describe('拖曳移動貼齊頁邊', () => {
  it('左邊靠近頁面左緣就吸過去', () => {
    expect(snapMove({ x: 5, y: 200, w: 300, h: 200 }, W, H, 8).x).toBe(0);
  });

  it('右邊靠近頁面右緣就吸過去', () => {
    expect(snapMove({ x: W - 300 + 6, y: 200, w: 300, h: 200 }, W, H, 8).x).toBe(W - 300);
  });

  it('離得遠就不動', () => {
    expect(snapMove({ x: 40, y: 200, w: 300, h: 200 }, W, H, 8)).toEqual({ x: 40, y: 200, w: 300, h: 200 });
  });
});

describe('拖角落等比縮放', () => {
  const start = { x: 100, y: 100, w: 300, h: 200 };

  it('對角不動、維持比例', () => {
    const r = resizeFromCorner(start, 'se', 550, 500, W, H, 1.5, 8);
    expect(r.x).toBe(100);
    expect(r.y).toBe(100);
    expect(r.w / r.h).toBeCloseTo(1.5);
    expect(r.w).toBeCloseTo(600); // 直向拉得比較遠：400 × 1.5
  });

  it('拖左上角：右下角不動', () => {
    const r = resizeFromCorner(start, 'nw', 250, 150, W, H, 1.5, 8);
    expect(r.x + r.w).toBeCloseTo(400);
    expect(r.y + r.h).toBeCloseTo(300);
  });

  it('拖的角靠近頁邊會吸過去', () => {
    const r = resizeFromCorner(start, 'se', W - 4, 300, W, H, 1.5, 8);
    expect(r.x + r.w).toBeCloseTo(W);
  });

  it('最小是頁寬的 20%，最大是鋪滿的 4 倍', () => {
    expect(resizeFromCorner(start, 'se', 0, 0, W, H, 1.5, 8).w).toBeCloseTo(W * 0.2);
    expect(resizeFromCorner(start, 'se', 99999, 99999, W, H, 1.5, 8).w).toBeCloseTo(coverRect(W, H, 1.5).w * 4);
  });
});

describe('拖四邊等比縮放', () => {
  const start = { x: 100, y: 100, w: 300, h: 200 };

  it('拖右邊：左邊不動、上下維持置中', () => {
    const r = resizeFromEdge(start, 'e', 550, 0, W, H, 1.5, 8);
    expect(r.x).toBe(100);
    expect(r.w).toBeCloseTo(450);
    expect(r.h).toBeCloseTo(300);
    expect(r.y + r.h / 2).toBeCloseTo(200);
  });

  it('拖上邊：下邊不動、左右維持置中', () => {
    const r = resizeFromEdge(start, 'n', 0, 0, W, H, 1.5, 8);
    expect(r.y + r.h).toBeCloseTo(300);
    expect(r.h).toBeCloseTo(300);
    expect(r.x + r.w / 2).toBeCloseTo(250);
  });

  it('拖的那一邊靠近頁邊會吸過去', () => {
    const r = resizeFromEdge(start, 'e', W - 5, 0, W, H, 1.5, 8);
    expect(r.x + r.w).toBeCloseTo(W);
  });
});

describe('比較背景設定', () => {
  it('位置不同就不一樣', () => {
    const a = { assetId: 'a', aspectRatio: 1.5, fit: { scale: 1, x: 0.4, y: 0.5 } };
    expect(sameBackground(a, { ...a, fit: { scale: 1, x: 0.5, y: 0.5 } })).toBe(false);
    expect(sameBackground(a, { ...a, fit: { ...a.fit } })).toBe(true);
  });
});
