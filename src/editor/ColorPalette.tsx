import { useEffect, useRef } from 'react';
import styled from 'styled-components';
import { Icon } from '../components/Icon';
import { addLibraryColor, PALETTE_SIZE, recentColors, sameColor, usePalette, type ColorGroup } from './colorLibrary';
import { addSwatchCss, emptySlotCss, swatchCss } from './swatch';

/**
 * 色票面板：固定色＋這本教材的顏色庫＋「＋」（V2 改版 FigJam〈決議｜顏色庫〉）。
 *
 *   兩排 two  文字：  白 灰 黑 ＋ ·      圖形：無 白 灰 黑 ＋
 *                     ○ ○ ○ ○ ○              ○ ○ ○ ○ ○      ← 一般色庫 5 格
 *   一排 one  圖形與表格的字：白 黑 ○ ○ ○ ＋      ← 短排 3 格，依序填、滿了從第一格換（2026-12-18）
 *             表格框線：白 灰 黑 ○ ＋           ← 一般色庫只露 1 格，放最近新增的
 *             頁面背景、儲存格背景：白 ○ ○ ○ ○ ＋  ← 淡色庫 4 格
 *
 * 選取環：目前的顏色跟哪一格一樣就圈哪一格；被色庫替換掉的顏色、多種顏色混選時，一格都不圈
 * （開啟面板的按鈕仍顯示實際顏色，見 dotBackground）。
 * 「＋」用原生選色器：拖的時候即時套用，確定（選色器關掉）才記進色庫。
 */

export type FixedColor = {
  label: string;
  /** 存進資料的值。null＝沒設（用預設）；也可以是 token 名稱，由 display 給畫面用的色。 */
  value: string | null;
  display?: string;
};

/**
 * 圖形與表格裡的字：固定白、黑，後面露 3 格一般色庫，一排六格（2026-12-18 定）。
 * 兩邊用同一組，改這裡就一起改。
 */
export const BOX_TEXT_FIXED: FixedColor[] = [
  { label: '白', value: '#FFFFFF' },
  { label: '黑', value: '#1A1A1A' },
];

type Props = {
  group: ColorGroup;
  fixed: FixedColor[];
  layout: 'two' | 'one';
  /** 一排時露出幾格色庫，不給就是整組。表格框線給 1，只露最近新增的那一色。 */
  slots?: number;
  /** 用短排（3 格，各自照順序循環，見 colorLibrary）。圖形與表格的字用。 */
  short?: boolean;
  /** 目前的值（跟 fixed.value 同一套寫法）。 */
  current: string | null;
  /** 選到兩種以上的顏色。 */
  mixed?: boolean;
  onPick: (value: string | null) => void;
  /** 點了固定色或色庫的格子之後（例如關掉選單）。選色器拖動時不呼叫。 */
  onDone?: () => void;
  label: string;
  /** 平均撐滿外層的寬（表格面板的灰底卡）。 */
  stretch?: boolean;
};

export function ColorPalette({ group, fixed, layout, slots, short, current, mixed, onPick, onDone, label, stretch }: Props) {
  const palette = usePalette(group);
  const shortRow = usePalette('short');
  const pickerRef = useRef<HTMLInputElement>(null);

  // 拖動中的顏色先放在 pending，選色器關掉才記進色庫。「關掉」有好幾種樣子，每一種都要接到：
  //   按 Enter → change 事件
  //   點選色器外面 → 頁面收到 pointerdown；外層的選單常常在這一下就收起來，元件跟著卸載
  // 所以 change、頁面上的下一次點擊、元件卸載，三個都記一次（記過就清掉，不會重複）。
  const pending = useRef<string | null>(null);
  useEffect(() => {
    const el = pickerRef.current;
    const commit = () => {
      if (!pending.current) return;
      addLibraryColor(group, pending.current);
      pending.current = null;
    };
    el?.addEventListener('change', commit);
    window.addEventListener('pointerdown', commit, true);
    return () => {
      el?.removeEventListener('change', commit);
      window.removeEventListener('pointerdown', commit, true);
      commit();
    };
  }, [group]);

  const shown = short
    ? shortRow.slots
    : slots !== undefined && slots < PALETTE_SIZE[group]
      ? recentColors(palette, slots)
      : palette.slots;

  const pick = (v: string | null) => {
    onPick(v);
    onDone?.();
  };

  const fixedCells = fixed.map((f) => {
    const paint = f.display ?? f.value ?? '#FFFFFF';
    return (
      <Swatch
        key={f.label}
        type="button"
        title={f.label}
        aria-label={f.label}
        aria-pressed={!mixed && sameColor(current, f.value)}
        $on={!mixed && sameColor(current, f.value)}
        $edge={isLight(paint)}
        style={{ background: dotBackground([paint]) }}
        onClick={() => pick(f.value)}
      />
    );
  });

  const slotCells = shown.map((c, i) =>
    c ? (
      <Swatch
        key={`s${i}`}
        type="button"
        title={c}
        aria-label={c}
        aria-pressed={!mixed && sameColor(current, c)}
        $on={!mixed && sameColor(current, c)}
        $edge={isLight(c)}
        style={{ background: c }}
        onClick={() => pick(c)}
      />
    ) : (
      <Empty key={`s${i}`} aria-hidden="true" />
    ),
  );

  const hex = current && /^#[0-9a-f]{6}$/i.test(current) ? current.toLowerCase() : group === 'light' ? '#ffffff' : '#1a1a1a';
  const add = (
    <Add key="add" type="button" title="新增顏色" $on={false}>
      <Icon name="plus" size={16} />
      <input
        ref={pickerRef}
        type="color"
        value={hex}
        onChange={(e) => {
          const c = e.target.value.toUpperCase();
          pending.current = c;
          onPick(c);
        }}
        aria-label={`新增${label}`}
        tabIndex={-1}
      />
    </Add>
  );

  if (layout === 'two') {
    // 第一排：固定色接「＋」，不滿五格的留白；第二排：色庫
    const pad = Math.max(0, 4 - fixed.length);
    return (
      <Grid role="group" aria-label={label} style={{ gridTemplateColumns: 'repeat(5, 28px)' }}>
        {fixedCells}
        {add}
        {Array.from({ length: pad }, (_, i) => <span key={`pad${i}`} />)}
        {slotCells}
      </Grid>
    );
  }
  const cells = fixed.length + shown.length + 1;
  return stretch ? (
    <Spread role="group" aria-label={label}>
      {fixedCells}
      {slotCells}
      {add}
    </Spread>
  ) : (
    <Grid role="group" aria-label={label} style={{ gridTemplateColumns: `repeat(${cells}, 28px)` }}>
      {fixedCells}
      {slotCells}
      {add}
    </Grid>
  );
}

/** 白、近白、透明在淡白的浮層上看不出邊，要補細框。 */
function isLight(c: string): boolean {
  if (c === 'transparent') return true;
  const m = /^#([0-9a-f]{6})$/i.exec(c);
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const lum = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  return lum > 0.9;
}

/**
 * 圓點的底：一種顏色就是那個色，「無」（transparent）是白底一條紅斜線，
 * 多種顏色混選時是幾色平分的圓餅。開啟色票的按鈕與色票本身共用。
 */
export function dotBackground(colors: string[]): string {
  const paint = (c: string) => (c === 'transparent' ? NONE : c);
  if (colors.length <= 1) return paint(colors[0] ?? 'transparent');
  const step = 100 / colors.length;
  const stops = colors.map((c, i) => `${c === 'transparent' ? '#FFFFFF' : c} ${i * step}% ${(i + 1) * step}%`);
  return `conic-gradient(${stops.join(', ')})`;
}

const NONE =
  'linear-gradient(to top right, transparent calc(50% - 1px), var(--ds-feedback-error-default) calc(50% - 1px), var(--ds-feedback-error-default) calc(50% + 1px), transparent calc(50% + 1px)), var(--ds-surface-raised)';

const Grid = styled.div`
  display: grid;
  gap: 10px;
  padding: 4px;
`;

const Spread = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px;
`;

const Swatch = styled.button<{ $on: boolean; $edge?: boolean }>`
  ${swatchCss}
`;

const Add = styled.button<{ $on: boolean }>`
  ${swatchCss}
  ${addSwatchCss}
`;

const Empty = styled.span`
  ${emptySlotCss}
`;
