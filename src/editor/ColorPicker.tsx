import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import styled from 'styled-components';
import { Icon } from '../components/Icon';
import { fieldCss } from './SidePanel';

/**
 * 自訂顏色的調色盤，取代瀏覽器內建的 <input type="color">。文字顏色、圖形、當頁背景、表格共用。
 *
 * 點色票列最後那一格（自訂顏色）時在色票選單旁邊彈出：上面是飽和度／明度方塊，下面一條色相，
 * 右邊是目前的顏色，底下 HEX 輸入框（打錯不套用）。瀏覽器有 EyeDropper 才多一顆吸管。
 *
 * 跟原本的原生選色器一樣：拖的時候一路呼叫 onChange，值是小寫的 #rrggbb。
 *
 * 外層選單各自用「點到選單外面就收起來」的判斷（看 data-text-popover 之類的屬性），
 * 這個調色盤掛在 body 上、不在選單裡，所以由呼叫端把外層選單的那個屬性傳進 hostAttrs，
 * 外層才會把點調色盤當成點在自己裡面。
 */

type Props = {
  /** 自訂顏色那一格，調色盤貼著它彈出。 */
  anchor: HTMLElement | null;
  value: string;
  onChange: (hex: string) => void;
  onClose: () => void;
  label?: string;
  hostAttrs?: Record<`data-${string}`, string>;
};

type Hsv = { h: number; s: number; v: number };

// ── 開著的調色盤：Esc 先收它，不連外層選單一起收 ─────────────────
// 外層選單也在 window 的捕獲階段聽 Esc，而且比調色盤先註冊。
// 這裡在模組載入時就註冊，順序一定排在它們前面，才能先接走這一下。
const openPickers: (() => void)[] = [];
if (typeof window !== 'undefined') {
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || openPickers.length === 0) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      openPickers[openPickers.length - 1]();
    },
    true
  );
}

export function ColorPicker({ anchor, value, onChange, onClose, label = '自訂顏色', hostAttrs }: Props) {
  const [hsv, setHsv] = useState<Hsv>(() => toHsv(value));
  const hex = hsvToHex(hsv);
  const lastSent = useRef(hex);
  const [text, setText] = useState(hex.slice(1).toUpperCase());
  const [editing, setEditing] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  // 外面改了值（例如點了別的色票）就跟上；自己送出去的不算，不然色相會在灰階時被歸零
  useEffect(() => {
    const n = normalizeHex(value);
    if (n && n !== lastSent.current) {
      lastSent.current = n;
      setHsv((prev) => toHsv(n, prev.h));
    }
  }, [value]);

  useEffect(() => {
    if (!editing) setText(hex.slice(1).toUpperCase());
  }, [hex, editing]);

  const commit = (next: Hsv) => {
    setHsv(next);
    const h = hsvToHex(next);
    if (h !== lastSent.current) {
      lastSent.current = h;
      onChange(h);
    }
  };

  // 收起來：點外面（自訂那一格本身除外，它自己會切換）、按 Esc
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const close = () => closeRef.current();
    openPickers.push(close);
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (rootRef.current?.contains(t) || anchor?.contains(t)) return;
      close();
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => {
      const i = openPickers.indexOf(close);
      if (i >= 0) openPickers.splice(i, 1);
      window.removeEventListener('pointerdown', onDown, true);
    };
  }, [anchor]);

  // 位置：貼在外層選單的右邊（不蓋住選單裡其他按鈕），放不下換左邊、下方、上方；都放不下就夾在視窗裡
  useLayoutEffect(() => {
    const place = () => {
      const el = rootRef.current;
      // 拖曳中不搬家：外層選單可能因為顏色改了而挪動，調色盤跟著跳，手指底下的顏色就不對了
      if (!anchor || !el || dragging.current) return;
      const a = anchor.getBoundingClientRect();
      // 外層選單（色票所在的那塊）；找不到就以那一格本身為準
      const host = (anchor.closest('[role="dialog"]') ?? anchor).getBoundingClientRect();
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const gap = 10;
      const m = 8;
      const clampX = (x: number) => Math.max(m, Math.min(x, vw - w - m));
      const clampY = (y: number) => Math.max(m, Math.min(y, vh - h - m));
      // 左右擺時，中線對齊那一格；但不高過外層選單的上緣（小選單時就是上緣對齊，表格那種長卡則貼著那一格）
      const sideTop = clampY(Math.max(host.top, a.top + a.height / 2 - h / 2));
      let top: number;
      let left: number;
      if (host.right + gap + w <= vw - m) {
        left = host.right + gap;
        top = sideTop;
      } else if (host.left - gap - w >= m) {
        left = host.left - gap - w;
        top = sideTop;
      } else if (a.bottom + gap + h <= vh - m) {
        top = a.bottom + gap;
        left = clampX(a.left + a.width / 2 - w / 2);
      } else if (a.top - gap - h >= m) {
        top = a.top - gap - h;
        left = clampX(a.left + a.width / 2 - w / 2);
      } else {
        left = clampX(a.left);
        top = clampY(a.bottom + gap);
      }
      setPos((p) => (p && p.top === top && p.left === left ? p : { top, left }));
    };
    // 外層選單會跟著選取範圍、工具列寬度移動（改了字色膠囊就會挪），每一幀對一次位置；沒變就不重畫
    let raf = 0;
    const loop = () => {
      place();
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [anchor]);

  // ── 拖曳：方塊與色相條共用 ──
  const drag = (apply: (x: number, y: number) => void) => ({
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const el = e.currentTarget;
      el.setPointerCapture(e.pointerId);
      dragging.current = true;
      const at = (ev: { clientX: number; clientY: number }) => {
        const r = el.getBoundingClientRect();
        apply(clamp01((ev.clientX - r.left) / r.width), clamp01((ev.clientY - r.top) / r.height));
      };
      at(e);
      const move = (ev: PointerEvent) => at(ev);
      const up = () => {
        dragging.current = false;
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointercancel', up);
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
    },
  });
  // 拖曳時的 hsv 要拿最新的，不能用 render 當下那份（色相拖完再拖方塊會跳回去）
  const hsvRef = useRef(hsv);
  hsvRef.current = hsv;
  const areaDrag = drag((x, y) => commit({ h: hsvRef.current.h, s: x, v: 1 - y }));
  const hueDrag = drag((x) => commit({ ...hsvRef.current, h: x * 360 }));

  const onAreaKey = (e: ReactKeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.01;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
    if (!d) return;
    e.preventDefault();
    commit({ h: hsv.h, s: clamp01(hsv.s + d[0]), v: clamp01(hsv.v + d[1]) });
  };
  const onHueKey = (e: ReactKeyboardEvent) => {
    const step = e.shiftKey ? 10 : 1;
    const d = { ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step }[e.key];
    if (d === undefined) return;
    e.preventDefault();
    commit({ ...hsv, h: Math.max(0, Math.min(360, hsv.h + d)) });
  };

  const onText = (raw: string) => {
    const cleaned = raw.replace(/[\s#]/g, '').slice(0, 6);
    setText(cleaned.toUpperCase());
    const n = normalizeHex(cleaned);
    if (n) commit(toHsv(n, hsv.h));
  };

  const eyeDropper = typeof window !== 'undefined' && 'EyeDropper' in window;
  const pickFromScreen = async () => {
    try {
      const Ctor = (window as unknown as { EyeDropper: new () => { open: () => Promise<{ sRGBHex: string }> } })
        .EyeDropper;
      const { sRGBHex } = await new Ctor().open();
      const n = normalizeHex(sRGBHex) ?? rgbStringToHex(sRGBHex);
      if (n) commit(toHsv(n, hsv.h));
    } catch {
      // 按 Esc 取消吸管，不用處理
    }
  };

  const pureHue = hsvToHex({ h: hsv.h, s: 1, v: 1 });

  return createPortal(
    <Card
      ref={rootRef}
      {...hostAttrs}
      data-ui
      role="dialog"
      aria-label={label}
      style={pos ?? { top: -9999, left: -9999, visibility: 'hidden' }}
    >
      <Area
        {...areaDrag}
        role="slider"
        tabIndex={0}
        aria-label="飽和度與明度"
        aria-valuetext={`飽和度 ${Math.round(hsv.s * 100)}%，明度 ${Math.round(hsv.v * 100)}%`}
        onKeyDown={onAreaKey}
        style={{ backgroundColor: pureHue }}
      >
        <Thumb style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: hex }} />
      </Area>

      <Row>
        <Hue
          {...hueDrag}
          role="slider"
          tabIndex={0}
          aria-label="色相"
          aria-valuemin={0}
          aria-valuemax={360}
          aria-valuenow={Math.round(hsv.h)}
          onKeyDown={onHueKey}
        >
          <Thumb style={{ left: `${(hsv.h / 360) * 100}%`, top: '50%', background: pureHue }} />
        </Hue>
        <Current style={{ background: hex }} aria-hidden />
      </Row>

      <Row>
        <Format>HEX</Format>
        <HexField>
          <span aria-hidden>#</span>
          <input
            value={text}
            onChange={(e) => onText(e.target.value)}
            onFocus={(e) => {
              setEditing(true);
              e.currentTarget.select();
            }}
            onBlur={() => setEditing(false)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
            spellCheck={false}
            autoComplete="off"
            maxLength={7}
            aria-label="色碼"
          />
        </HexField>
        {eyeDropper && (
          <Dropper type="button" onClick={pickFromScreen} title="從畫面上吸取顏色" aria-label="從畫面上吸取顏色">
            <Icon name="pipette" size={20} />
          </Dropper>
        )}
      </Row>
    </Card>,
    document.body
  );
}

// ── 色彩換算 ─────────────────────────────────────────────

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/** #abc、#aabbcc、#aabbccdd（透明度略過）→ 小寫 #rrggbb；認不得回 null。 */
function normalizeHex(v: string): string | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(v.trim());
  if (!m) return null;
  let h = m[1].toLowerCase();
  if (h.length === 3) h = h.replace(/./g, (c) => c + c);
  return `#${h.slice(0, 6)}`;
}

function rgbStringToHex(v: string): string | null {
  const m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(v);
  if (!m) return null;
  return `#${[m[1], m[2], m[3]].map((x) => Math.min(255, +x).toString(16).padStart(2, '0')).join('')}`;
}

/** 字串轉 HSV。認不得的（語意色、var()）跟原生選色器一樣當黑色。灰階沒有色相，沿用 keepHue。 */
function toHsv(v: string, keepHue = 0): Hsv {
  const hex = normalizeHex(v) ?? rgbStringToHex(v) ?? '#000000';
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = keepHue;
  if (d > 0) {
    if (max === r) h = 60 * (((g - b) / d) % 6);
    else if (max === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

function hsvToHex({ h, s, v }: Hsv): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    const c = v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
    return Math.round(c * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${f(5)}${f(3)}${f(1)}`;
}

// ── 樣式 ─────────────────────────────────────────────────

const Card = styled.div`
  position: fixed;
  /* 疊在所有選單與左側表格卡（1000）之上 */
  z-index: 1100;
  inline-size: 264px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  /* 間距收緊（2026-12-22 乙練：空格太大）：列與列 8，色塊下面多留 4 */
  gap: ${(p) => p.theme.space.gapSm};
  padding: ${(p) => p.theme.space.insetSm};
  border-radius: ${(p) => p.theme.radius.panel};
  /* 浮層一律淡白底（#FAFAFA），陰影用選單共用的那一組 */
  background: ${(p) => p.theme.surface.page};
  box-shadow: ${(p) => p.theme.shadow.popover};
  font-family: ${(p) => p.theme.typography.fontSans};
  font-size: ${(p) => p.theme.typography.bodySmSize};
  color: ${(p) => p.theme.text.primary};
  writing-mode: horizontal-tb;
  user-select: none;
`;

const Area = styled.div`
  position: relative;
  block-size: 168px;
  margin-block-end: ${(p) => p.theme.space.gapXs};
  border-radius: ${(p) => p.theme.radius.tile};
  /* 白往右變成純色、黑由下往上蓋：就是飽和度（左右）與明度（上下） */
  background-image: linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent);
  cursor: crosshair;
  touch-action: none;
  outline: none;
  &:focus-visible { box-shadow: 0 0 0 2px ${(p) => p.theme.surface.raised}, 0 0 0 4px ${(p) => p.theme.border.focus}; }
`;

const Hue = styled.div`
  position: relative;
  flex: 1;
  block-size: 12px;
  /* 把手到兩端還要整顆看得到，所以左右各讓出半顆 */
  margin-inline: 9px;
  border-radius: ${(p) => p.theme.radius.control};
  background: linear-gradient(to right, #f00, #ff0 16.67%, #0f0 33.33%, #0ff 50%, #00f 66.67%, #f0f 83.33%, #f00);
  cursor: pointer;
  touch-action: none;
  outline: none;
  /* 細條好按：可點範圍往上下各撐出去 */
  &::before { content: ''; position: absolute; inset: -12px -9px; }
  &:focus-visible { box-shadow: 0 0 0 2px ${(p) => p.theme.surface.raised}, 0 0 0 4px ${(p) => p.theme.border.focus}; }
`;

const Thumb = styled.span`
  position: absolute;
  inline-size: 18px;
  block-size: 18px;
  box-sizing: border-box;
  border-radius: 999px;
  border: 3px solid ${(p) => p.theme.surface.raised};
  box-shadow: 0 0 0 1px ${(p) => p.theme.border.default}, 0 1px 4px rgba(26, 25, 23, 0.3);
  transform: translate(-50%, -50%);
  pointer-events: none;
`;

const Row = styled.div`
  display: flex;
  align-items: center;
  gap: ${(p) => p.theme.space.gapSm};
`;

const Current = styled.span`
  flex-shrink: 0;
  inline-size: 28px;
  block-size: 28px;
  border-radius: ${(p) => p.theme.radius.field};
  /* 不畫灰框（乙練 12-22：一圈灰很醜）；淡淡的影子讓白色也看得出來 */
  box-shadow: 0 1px 3px rgba(26, 25, 23, 0.16);
`;

const Format = styled.span`
  flex-shrink: 0;
  padding-inline: 4px 2px;
  color: ${(p) => p.theme.text.secondary};
  font-variant-numeric: tabular-nums;
`;

const HexField = styled.label`
  ${fieldCss}
  flex: 1;
  min-inline-size: 0;
  display: flex;
  align-items: center;
  gap: 4px;
  cursor: text;
  &:focus-within {
    background: ${(p) => p.theme.surface.raised};
    border-color: ${(p) => p.theme.border.hover};
  }
  span { color: ${(p) => p.theme.text.tertiary}; }
  input {
    flex: 1;
    min-inline-size: 0;
    padding: 0;
    border: none;
    background: transparent;
    font: inherit;
    color: inherit;
    letter-spacing: 0.04em;
    font-variant-numeric: tabular-nums;
    outline: none;
    user-select: text;
  }
`;

const Dropper = styled.button`
  flex-shrink: 0;
  display: grid;
  place-items: center;
  inline-size: 36px;
  block-size: 36px;
  padding: 0;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: ${(p) => p.theme.icon.default};
  cursor: pointer;
  &:hover { background: ${(p) => p.theme.surface.sunken}; }
  &:focus-visible { outline: 2px solid ${(p) => p.theme.border.focus}; outline-offset: 1px; }
`;
