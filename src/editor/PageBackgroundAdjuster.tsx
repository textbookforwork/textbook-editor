import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import styled, { createGlobalStyle } from 'styled-components';
import { urlOf } from './assets';
import { useEditorCtx } from './EditorContext';
import { Done, Ghost } from '../components/blocks/ImageCropper';
import { Grip, type Handle } from './ResizeHandles';
import {
  bgRect,
  coverRect,
  fitOf,
  resizeFromCorner,
  resizeFromEdge,
  snapMove,
  type BgRect,
  type Corner,
  type Edge,
} from '../model/pageBackground';
import type { PageBackground } from '../model/types';

/** 吸附的距離：螢幕上 8px 以內貼齊頁邊。 */
const SNAP_PX = 8;
/** 跟圖片元件一樣：四角圓點、四邊膠囊。不管拖哪一顆都是等比縮放。 */
const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const isEdge = (h: Handle): h is Edge => h.length === 1;

type Common = {
  /** 調整中、還沒存的那一份背景。 */
  value: PageBackground;
  /** 頁面大小（頁座標）。 */
  pageW: number;
  pageH: number;
  /** 頁面整頁縮放的倍率。 */
  scale: number;
};

function rectOf({ value, pageW, pageH }: Common): BgRect | null {
  if (!value.aspectRatio) return null;
  return bgRect(value, pageW, pageH) ?? coverRect(pageW, pageH, value.aspectRatio);
}

/**
 * 頁面外那一截圖，半透明。放在頁面「前面」（DOM 順序），頁面的白底會蓋住頁內那一段，
 * 只剩超出的部分露在頁外——頁內的部分由頁面自己畫，跟存好之後長得一模一樣。
 */
export function PageBackgroundGhost(props: Common) {
  const r = rectOf(props);
  if (!r || !props.value.assetId) return null;
  const s = props.scale;
  return (
    <GhostImg
      aria-hidden
      style={{
        left: r.x * s,
        top: r.y * s,
        width: r.w * s,
        height: r.h * s,
        backgroundImage: `url(${urlOf(props.value.assetId)})`,
      }}
    />
  );
}

type Props = Common & {
  onDraft: (next: PageBackground) => void;
  onDone: () => void;
  onCancel: () => void;
};

/**
 * 背景圖的調整模式：直接在頁面上拖圖移動、拖四角等比縮放，靠近頁邊會吸過去。
 * 頁面邊界固定，超出的部分照樣隱藏；原圖不裁，下次調整還拿得回來。
 *
 * 調整中的那一份由外面拿著，按「完成」才寫進文件，所以整次調整只佔一步復原。
 * 跟元件的圖片裁切一樣，調整時畫面上其他東西都碰不到，只剩外框與取消、完成。
 */
export function PageBackgroundAdjuster(props: Props) {
  const { value, pageW, pageH, scale, onDraft, onDone, onCancel } = props;
  const ed = useEditorCtx();
  const deselect = ed?.deselect;
  const setHoverGap = ed?.setHoverGap;
  const rootRef = useRef<HTMLDivElement>(null);
  const aspect = value.aspectRatio;

  // 進來時收掉選取與文字游標，鍵盤才不會還在改課文
  useEffect(() => {
    deselect?.();
    setHoverGap?.(null);
  }, [deselect, setHoverGap]);

  // 取消、完成跟著頁面：放在頁面正下方，頁面塞滿畫面時停在視窗底部上方，不會被擠出畫面
  const [barPos, setBarPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const place = () => {
      const box = rootRef.current?.getBoundingClientRect();
      if (!box) return;
      const top = Math.min(box.bottom + 12, window.innerHeight - BAR_H - 16);
      setBarPos((p) => (p && p.left === box.left + box.width / 2 && p.top === top ? p : { left: box.left + box.width / 2, top }));
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [pageW, pageH, scale]);

  // 舊存檔沒存比例：讀一次原圖補上
  useEffect(() => {
    if (aspect || !value.assetId) return;
    const img = new Image();
    img.onload = () => {
      if (img.naturalHeight > 0) onDraft({ ...value, aspectRatio: img.naturalWidth / img.naturalHeight });
    };
    img.src = urlOf(value.assetId) ?? '';
  }, [aspect, value, onDraft]);

  // Esc 取消、Enter 完成；復原、刪除這類快捷鍵在調整中不放行
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        onDone();
      } else if (e.metaKey || e.ctrlKey || e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onCancel, onDone]);

  const r = rectOf(props);

  const start = (handle: Handle | null) => (e: React.PointerEvent) => {
    if (!r || !aspect) return;
    e.preventDefault();
    e.stopPropagation();
    const root = rootRef.current;
    if (!root) return;
    const r0 = r;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const threshold = SNAP_PX / scale;
    const move = (ev: PointerEvent) => {
      let next: BgRect;
      if (handle) {
        // 指標換成頁座標：頁面左上角是原點
        const box = root.getBoundingClientRect();
        const px = (ev.clientX - box.left) / scale;
        const py = (ev.clientY - box.top) / scale;
        next = isEdge(handle)
          ? resizeFromEdge(r0, handle, px, py, pageW, pageH, aspect, threshold)
          : resizeFromCorner(r0, handle as Corner, px, py, pageW, pageH, aspect, threshold);
      } else {
        const moved = { ...r0, x: r0.x + (ev.clientX - x0) / scale, y: r0.y + (ev.clientY - y0) / scale };
        next = snapMove(moved, pageW, pageH, threshold);
      }
      const fit = fitOf(next, pageW, pageH, aspect);
      const { fit: _old, ...rest } = value;
      onDraft(fit ? { ...rest, fit } : rest);
    };
    // 掛在捕獲階段：調整層把 pointermove 攔下不往外傳（免得編輯區算插入點），冒泡階段的監聽收不到
    const up = () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
  };

  return (
    <>
      <LockOthers />
      {/* 事件不往外傳：編輯區會拿 pointermove 算插入點、拿 click 開插入面板 */}
      <Root
        ref={rootRef}
        data-bg-adjuster
        style={{ width: pageW * scale, height: pageH * scale }}
        onPointerMove={stop}
        onPointerDown={stop}
        onPointerUp={stop}
        onClick={stop}
      >
        {r && (
          <Frame
            data-bg-hit
            style={{ left: r.x * scale, top: r.y * scale, width: r.w * scale, height: r.h * scale }}
            onPointerDown={start(null)}
            aria-label="移動背景圖片"
          >
            {HANDLES.map((h) => (
              <Grip key={h} $h={h} onPointerDown={start(h)} aria-label="縮放背景圖片" />
            ))}
          </Frame>
        )}
      </Root>
      {barPos &&
        createPortal(
          // 成對時主要按鈕在右：取消｜完成
          <Bar data-bg-hit style={barPos} onPointerDown={stop} onPointerMove={stop} onClick={stop}>
            <Ghost type="button" onClick={onCancel}>
              取消
            </Ghost>
            <Done type="button" onClick={onDone}>
              完成
            </Done>
          </Bar>,
          document.body
        )}
    </>
  );
}

/** 調整時畫面上其他東西都碰不到（滑過、點擊、游標樣式都不反應），只剩外框與按鈕能操作。 */
const LockOthers = createGlobalStyle`
  body * { pointer-events: none !important; }
  [data-bg-hit], [data-bg-hit] * { pointer-events: auto !important; }
`;

const stop = (e: React.SyntheticEvent) => e.stopPropagation();
const BAR_H = 32;

const GhostImg = styled.div`
  position: absolute;
  background-size: 100% 100%;
  background-repeat: no-repeat;
  opacity: 0.4;
  pointer-events: none;
`;

/** 貼著頁面的一層，用實體座標擺外框；不佔版面。 */
const Root = styled.div`
  position: absolute;
  top: 0;
  left: 0;
  z-index: 20;
  writing-mode: horizontal-tb;
  pointer-events: none;
`;

const Frame = styled.div`
  position: absolute;
  box-sizing: border-box;
  outline: ${(p) => p.theme.border.widthSelected} solid ${(p) => p.theme.tool.border};
  outline-offset: -1px;
  cursor: move;
  touch-action: none;
`;

/** 取消、完成：浮層掛在 body 上、以視窗座標定位，不佔頁面的版面。 */
const Bar = styled.div`
  position: fixed;
  z-index: 900;
  transform: translateX(-50%);
  display: flex;
  gap: 6px;
  writing-mode: horizontal-tb;
`;
