import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ColorPalette, type FixedColor } from './ColorPalette';
import styled, { css } from 'styled-components';
import { Icon } from '../components/Icon';
import { pickFile, putImage, urlOf } from './assets';
import { useEditorCtx } from './EditorContext';
import type { PageBackground } from '../model/types';

/**
 * 當頁背景。按鈕貼在頁面左上角的頁外，點開是一排色票與「上傳圖片」。
 * 顏色與圖片可以並存：圖片沒蓋到的地方（縮小或移開之後）露出顏色。「清除」兩者一起清，回到白色。
 * 上傳或更換圖片一律先鋪滿整頁，要調整再按「調整圖片」進頁面上的調整模式。
 *
 * 固定色只有白（＝沒設背景），其他顏色走淡色庫，跟儲存格背景共用（見 ColorPalette）。
 * 背景用來襯托課文，所以這一組叫淡色。
 */
const PAGE_FIXED: FixedColor[] = [{ label: '白', value: null, display: '#FFFFFF' }];

type Props = {
  value: PageBackground | undefined;
  /** 這一頁是接續上一段開始的，背景掛不上去（它屬於上一頁的那一列）。 */
  disabled?: boolean;
  onChange: (next: PageBackground | null) => void;
  /** 進入頁面上的調整模式（移動、縮放背景圖）。 */
  onAdjust: () => void;
};

export function PageBackgroundButton({ value, disabled, onChange, onAdjust }: Props) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const ed = useEditorCtx();

  // 跟浮動膠囊、插入面板同一時間只開一個：打開時放掉選取、收掉插入面板；
  // 之後又選了元件或字（例如用鍵盤），這個彈窗就收起來
  const toggle = () => {
    if (!open) {
      ed?.deselect();
      ed?.openInsert(null);
    }
    setOpen(!open);
  };
  const busy = !!ed?.selectedBlockId || !!ed?.inlineSelection || (ed?.insertAt ?? null) !== null;
  useEffect(() => {
    if (busy) setOpen(false);
  }, [busy]);

  useEffect(() => {
    if (!open) return;
    const place = () => {
      const r = btnRef.current?.getBoundingClientRect();
      if (r) setPos({ top: r.bottom + 8, left: r.left });
    };
    place();
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('[data-bg-popover]') || t === btnRef.current) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);

  const has = !!(value?.color || value?.assetId);
  const hasImage = !!value?.assetId;

  // 換顏色不動圖片；選白＝拿掉顏色，圖片還在
  const pickColor = (c: string | null) => {
    const { color: _old, ...rest } = value ?? {};
    const next: PageBackground = c ? { ...rest, color: c } : rest;
    onChange(next.color || next.assetId ? next : null);
  };

  // 新圖一律鋪滿：比例跟舊圖多半不同，沿用舊的位置大小對不上
  const upload = async () => {
    const file = await pickFile('image/*');
    if (!file) return;
    const { assetId, aspectRatio } = await putImage(file);
    onChange({ ...(value?.color ? { color: value.color } : {}), assetId, aspectRatio });
  };
  return (
    <>
      <Btn
        ref={btnRef}
        type="button"
        data-ui
        disabled={disabled}
        $open={open}
        $has={has}
        onClick={toggle}
        title={disabled ? '這一頁接續上一段，背景跟著上一頁' : '當頁背景'}
        aria-label="當頁背景"
      >
        <Icon name="palette" size={16} />
        {has && (
          <Dot
            style={{
              background: value?.assetId ? `center / cover url(${urlOf(value.assetId)})` : value?.color,
            }}
          />
        )}
      </Btn>

      {open &&
        pos &&
        createPortal(
          <Pop data-bg-popover data-ui style={pos} role="dialog" aria-label="當頁背景">
            <ColorPalette
              group="light"
              layout="one"
              fixed={PAGE_FIXED}
              current={value?.color ?? null}
              label="當頁背景"
              onPick={pickColor}
            />
            {/* 成對時主要按鈕在右：清除在左、上傳圖片在右。有圖時主要動作是下面整列的「調整圖片」 */}
            <Actions>
              {has && (
                <Act type="button" onClick={() => onChange(null)}>
                  清除
                  <Icon name="x" size={16} />
                </Act>
              )}
              {hasImage ? (
                <Act type="button" onClick={upload}>
                  更換圖片
                  <Icon name="upload" size={16} />
                </Act>
              ) : (
                <UploadAct type="button" onClick={upload}>
                  上傳圖片
                  <Icon name="upload" size={16} />
                </UploadAct>
              )}
            </Actions>
            {hasImage && (
              <Actions>
                <UploadAct
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onAdjust();
                  }}
                >
                  調整圖片
                </UploadAct>
              </Actions>
            )}
          </Pop>,
          document.body
        )}
    </>
  );
}

/**
 * 狀態照 Figma 的方塊按鈕：平常白底淺灰框、滑過框變深、彈窗開著（選中）單一圈橄欖綠框、
 * 停用淡框淡圖示。每一頁旁都有一顆，所以平常半透明，滑過或已設背景才全亮。
 * 鍵盤焦點也用那一圈綠框，不另外畫外圈——兩圈疊在一起很亂。
 */
const Btn = styled.button<{ $open: boolean; $has: boolean }>`
  position: absolute;
  inset-inline-start: -40px;
  inset-block-start: 0;
  inline-size: 28px;
  block-size: 28px;
  /* 按鈕預設左右各 6px 內距，28px 扣掉後裝不下 20px 圖示，會被擠歪 */
  padding: 0;
  display: grid;
  place-items: center;
  border-radius: ${(p) => p.theme.radius.field};
  border: ${(p) => p.theme.border.widthFocus} solid
    ${(p) => (p.$open ? p.theme.border.selected : p.theme.border.subtle)};
  background: ${(p) => p.theme.surface.raised};
  color: ${(p) => p.theme.icon.default};
  cursor: pointer;
  opacity: ${(p) => (p.$open || p.$has ? 1 : 0.35)};
  transition: opacity 0.12s, border-color 0.12s;

  &:hover:not(:disabled) {
    opacity: 1;
    border-color: ${(p) => (p.$open ? p.theme.border.selected : p.theme.border.hover)};
  }
  &:focus-visible {
    outline: none;
    opacity: 1;
    border-color: ${(p) => p.theme.border.selected};
  }
  &:disabled {
    cursor: default;
    opacity: 0.35;
    color: ${(p) => p.theme.icon.disabled};
    border-color: ${(p) => p.theme.border.subtle};
  }
`;

const Dot = styled.span`
  position: absolute;
  inset-inline-end: -4px;
  inset-block-end: -4px;
  inline-size: 12px;
  block-size: 12px;
  border-radius: 999px;
  border: 2px solid ${(p) => p.theme.surface.raised};
  box-shadow: 0 0 0 1px ${(p) => p.theme.border.subtle};
`;

const Pop = styled.div`
  position: fixed;
  z-index: 900;
  display: flex;
  flex-direction: column;
  gap: ${(p) => p.theme.space.gapMd};
  padding: ${(p) => p.theme.space.insetSm};
  border-radius: ${(p) => p.theme.radius.panel};
  /* 浮層一律用淡白底（#FAFAFA），跟設定面板、共享對話框同一色 */
  background: ${(p) => p.theme.surface.page};
  /* 跟其他選單（Dropdown、文字工具的彈窗）同一款：白底圓角、用選單共用的浮層陰影（細線＋兩層陰影） */
  box-shadow: ${(p) => p.theme.shadow.popover};
  writing-mode: horizontal-tb;
`;

/**
 * 兩顆的尺寸、字級、圖示都以「清除」為準（這個彈窗小，用全站主要按鈕的 14px 會太重），
 * 只差配色：上傳是主要動作，黑底；清除是次要動作，白底灰框。
 * 黑底那顆也畫同寬的框（同色），兩顆才會等高。
 */
const actCss = css`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font: inherit;
  font-size: var(--ds-typography-label-size);
  min-block-size: ${(p) => p.theme.control.heightSm};
  padding: 0 10px;
  cursor: pointer;
  border-radius: ${(p) => p.theme.radius.control};
`;

const UploadAct = styled.button`
  ${actCss}
  border: ${(p) => p.theme.border.widthDefault} solid ${(p) => p.theme.action.primaryBg};
  background: ${(p) => p.theme.action.primaryBg};
  color: ${(p) => p.theme.action.primaryText};
  &:hover {
    background: ${(p) => p.theme.action.primaryBgHover};
    border-color: ${(p) => p.theme.action.primaryBgHover};
  }
`;

/* 上傳圖片（與清除）撐滿整列，跟上面的色票同寬，不會一顆按鈕偏在左邊 */
const Actions = styled.div`
  display: flex;
  gap: 6px;

  & > * { flex: 1; justify-content: center; }
`;

const Act = styled.button`
  ${actCss}
  border: ${(p) => p.theme.border.widthDefault} solid ${(p) => p.theme.border.subtle};
  background: ${(p) => p.theme.surface.raised};
  color: ${(p) => p.theme.text.secondary};
  /* 次要按鈕的滑過：品牌深綠的框與字（跟「新增補充」「插入標籤」同一款） */
  &:hover { border-color: ${(p) => p.theme.border.accent}; color: ${(p) => p.theme.text.accent}; }
`;
