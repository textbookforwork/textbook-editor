import { useSyncExternalStore } from 'react';
import { colorsKey } from '../shelf/library';
import { activeBook } from './persist';

/**
 * 顏色庫：老師用「＋」挑過的顏色，一本教材一份（V2 改版討論 FigJam〈決議｜顏色庫〉，2026-12-17）。
 *
 *   一般色 normal  5 格：文字、圖形（填色／外框）、線段、表格框線共用
 *   淡色   light   4 格：頁面背景、儲存格背景共用
 *   短排   short   3 格：圖形與表格的字只露 3 格（2026-12-18）。跟一般色同一串新增，
 *                        任何地方新增的一般色都會依序填進來，但三格有自己的位置與循環：
 *                        A → AB → ABC → DBC → DEC，已經在的顏色不換位置
 *
 * 規則：
 * - 一開始全空，只顯示各工具自己的固定色（白灰黑等，不在這裡）。
 * - 新的顏色依序填進空格；填滿後從第一格開始循環替換最舊的。
 * - 替換的是色票，已經上了這個色的文字、圖形不會跟著變。
 * - 重複的顏色（跟固定色或已有的格子一樣）不佔新格，只把它記成「最近新增」。
 * - 選色器確定（關掉）時才記，拖著試色的過程不記。
 *
 * 存在 localStorage，不進文件、不進復原紀錄：按復原退的是內容，色庫留著。
 * 唯讀開啟（沒有 activeBook）時只放在記憶體。
 */

export type ColorGroup = 'normal' | 'light';

export type Palette = {
  /** 固定長度，沒填的是 null。 */
  slots: (string | null)[];
  /** 下一個新顏色要放的格子。 */
  next: number;
  /** 最近新增（或重複選到）的那一格。表格框線只有一格，顯示這一格。 */
  last: number | null;
};

/** 存下來的各排。short 不是一組顏色，是一般色的另一種排法（見上方說明）。 */
export type PaletteKey = ColorGroup | 'short';

export type ColorLibrary = Record<PaletteKey, Palette>;

export const PALETTE_SIZE: Record<PaletteKey, number> = { normal: 5, light: 4, short: 3 };

/** 各組固定色的色碼。選色器挑到一樣的顏色就不記進色庫。 */
const FIXED_HEX: Record<ColorGroup, string[]> = {
  normal: ['#FFFFFF', '#9D9D9D', '#6A6A6A', '#1A1A1A'],
  light: ['#FFFFFF'],
};

/** 舊版存下的墨色，跟現在的黑是同一色（文字主色 token 是 #1A1A1A）。 */
const ALIASES: Record<string, string> = { '#1A1917': '#1A1A1A' };

/** 色碼統一成大寫 #RRGGBB；token、transparent 這類照原樣。 */
export function normalizeColor(c: string): string {
  const s = c.trim();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(s);
  const hex = short ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}` : s;
  const up = /^#[0-9a-f]{6}$/i.test(hex) ? hex.toUpperCase() : hex;
  return ALIASES[up] ?? up;
}

/** 兩個色值是不是同一色。null（沒設）只跟 null 相等。 */
export function sameColor(a: string | null | undefined, b: string | null | undefined): boolean {
  if (a == null || b == null) return a == null && b == null;
  return normalizeColor(a) === normalizeColor(b);
}

export const emptyPalette = (key: PaletteKey): Palette => ({
  slots: Array(PALETTE_SIZE[key]).fill(null),
  next: 0,
  last: null,
});

export const emptyLibrary = (): ColorLibrary => ({
  normal: emptyPalette('normal'),
  light: emptyPalette('light'),
  short: emptyPalette('short'),
});

/** 新增一個顏色。純函式：同樣的輸入回同樣的結果，沒變就回原物件。 */
export function addToPalette(p: Palette, group: ColorGroup, color: string): Palette {
  const c = normalizeColor(color);
  if (!/^#[0-9A-F]{6}$/.test(c) || FIXED_HEX[group].includes(c)) return p;
  const at = p.slots.findIndex((s) => s === c);
  if (at >= 0) return p.last === at ? p : { ...p, last: at };
  const slots = p.slots.slice();
  slots[p.next] = c;
  return { slots, next: (p.next + 1) % slots.length, last: p.next };
}

/**
 * 最近新增的 n 色，新的在前；不足 n 色的用 null 補（畫成虛線空格）。
 * 表格框線只露 1 格時用；舊存檔補短排時也用它挑出最近的 3 色。
 * 「最近」先看 last（重複選到也算），其餘照填入的先後往回數。
 */
export function recentColors(p: Palette, n: number): (string | null)[] {
  const size = p.slots.length;
  const order = [
    ...(p.last !== null ? [p.last] : []),
    ...Array.from({ length: size }, (_, i) => (p.next - 1 - i + size * 2) % size),
  ];
  const out: string[] = [];
  for (const i of order) {
    const c = p.slots[i];
    if (c && !out.includes(c)) out.push(c);
    if (out.length === n) break;
  }
  return [...out, ...Array(n - out.length).fill(null)];
}

/** 還沒有短排的舊存檔：拿一般色最近的 3 色，照新增的先後依序填進去。 */
export function seedShort(normal: Palette): Palette {
  return recentColors(normal, PALETTE_SIZE.short)
    .filter((c): c is string => c !== null)
    .reverse()
    .reduce((p, c) => addToPalette(p, 'normal', c), emptyPalette('short'));
}

/** 讀回來的東西不一定是現在的形狀（手改、舊版），長度或欄位不對就修成合法的。 */
function sanitize(raw: unknown, key: PaletteKey): Palette {
  const size = PALETTE_SIZE[key];
  const r = (raw ?? {}) as Partial<Palette>;
  const slots = Array.from({ length: size }, (_, i) => {
    const v = Array.isArray(r.slots) ? r.slots[i] : null;
    return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? normalizeColor(v) : null;
  });
  const idx = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < size ? v : null);
  const last = idx(r.last);
  return { slots, next: idx(r.next) ?? 0, last: last !== null && slots[last] ? last : null };
}

// ── 存放 ─────────────────────────────────────────────────

const memory = new Map<string, ColorLibrary>();
const listeners = new Set<() => void>();
const SCRATCH = '__scratch__';

function load(book: string): ColorLibrary {
  const hit = memory.get(book);
  if (hit) return hit;
  let lib = emptyLibrary();
  if (book !== SCRATCH) {
    try {
      const raw = localStorage.getItem(colorsKey(book));
      if (raw) {
        const j = JSON.parse(raw) as Partial<ColorLibrary>;
        const normal = sanitize(j.normal, 'normal');
        lib = { normal, light: sanitize(j.light, 'light'), short: j.short ? sanitize(j.short, 'short') : seedShort(normal) };
      }
    } catch {
      // 壞掉就當空的
    }
  }
  memory.set(book, lib);
  return lib;
}

const currentBook = () => activeBook() ?? SCRATCH;

export function addLibraryColor(group: ColorGroup, color: string) {
  const book = currentBook();
  const lib = load(book);
  const next = addToPalette(lib[group], group, color);
  // 一般色同時依序填進短排；短排裡已經有的顏色不動
  const short = group === 'normal' ? addToPalette(lib.short, 'normal', color) : lib.short;
  if (next === lib[group] && short === lib.short) return;
  const updated = { ...lib, [group]: next, short };
  memory.set(book, updated);
  if (book !== SCRATCH) {
    try {
      localStorage.setItem(colorsKey(book), JSON.stringify(updated));
    } catch {
      // 存不進去：這次開著的期間還在，重新開啟才會不見
    }
  }
  listeners.forEach((fn) => fn());
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

/** 這一本的某一排色庫。各面板同時開著時，一邊新增另一邊馬上看得到。 */
export function usePalette(key: PaletteKey): Palette {
  return useSyncExternalStore(subscribe, () => load(currentBook())[key]);
}
