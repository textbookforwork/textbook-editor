import { css } from 'styled-components';

/**
 * 色票圓點，文字顏色、圖形填色與框線、頁面背景、表格共用（排法與規則見 ColorPalette.tsx）。
 * 平常只有色塊，不加灰色內框——內框疊在彩色圓點邊緣會變成一圈髒灰；只有白、近白與「無」
 * 在淡白的浮層上看不出邊，才補一圈細框（$edge）。
 * 選中的外面一圈白、再一圈品牌深綠（box-shadow 畫，不佔版面、不推擠旁邊）。
 */
export const swatchCss = css<{ $on: boolean; $edge?: boolean }>`
  position: relative;
  display: grid;
  place-items: center;
  inline-size: 28px;
  block-size: 28px;
  padding: 0;
  border: none;
  border-radius: 999px;
  cursor: pointer;
  box-shadow: ${(p) =>
    p.$on ? `0 0 0 2px ${p.theme.surface.raised}, 0 0 0 4px ${p.theme.brand.accentOnLight}` : 'none'};
  transition: box-shadow 0.12s, transform 0.12s;

  &::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    pointer-events: none;
    box-shadow: ${(p) => (p.$edge ? `inset 0 0 0 1px ${p.theme.border.default}` : 'none')};
  }

  &:hover {
    box-shadow: ${(p) =>
      p.$on
        ? `0 0 0 2px ${p.theme.surface.raised}, 0 0 0 4px ${p.theme.brand.accentOnLight}`
        : `0 0 0 2px ${p.theme.surface.raised}, 0 0 0 3px ${p.theme.border.default}`};
  }
  &:active { transform: scale(0.94); }
`;

/** 「＋」那一格（疊在 swatchCss 之後）：白底實線框、深色加號，永遠是加號。真正的 <input type="color"> 疊在上面。 */
export const addSwatchCss = css`
  line-height: 0;
  color: ${(p) => p.theme.icon.default};
  background: ${(p) => p.theme.surface.raised};
  &::after { box-shadow: inset 0 0 0 1px ${(p) => p.theme.border.default}; }
  &:hover::after { box-shadow: inset 0 0 0 1px ${(p) => p.theme.border.hover}; }

  svg { display: block; }

  input {
    position: absolute;
    inset: 0;
    opacity: 0;
    inline-size: 100%;
    block-size: 100%;
    cursor: pointer;
  }
`;

/** 還沒放顏色的自訂位置：虛線圓，只佔位置。 */
export const emptySlotCss = css`
  display: block;
  box-sizing: border-box;
  inline-size: 28px;
  block-size: 28px;
  border-radius: 999px;
  border: 1.5px dashed ${(p) => p.theme.border.default};
`;
