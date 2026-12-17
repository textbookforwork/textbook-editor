// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ThemeProvider } from 'styled-components';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { theme } from '../styles/theme';
import { setActiveBook } from './persist';
import { ColorPalette } from './ColorPalette';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let n = 0;
let host: HTMLDivElement;
let root: Root;
const stored = () => JSON.parse(localStorage.getItem(`ds-editor:colors:palette-test-${n}`) ?? 'null')?.normal?.slots;

/** 模擬原生選色器：拖動只發 input，按 Enter 才另外發 change。 */
function drag(hex: string) {
  const el = host.querySelector<HTMLInputElement>('input[type=color]')!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, hex);
  act(() => {
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function mount() {
  act(() => {
    root.render(
      createElement(
        ThemeProvider,
        { theme },
        createElement(ColorPalette, {
          group: 'normal',
          layout: 'two',
          fixed: [{ label: '黑', value: null }],
          current: null,
          onPick: () => {},
          label: '文字顏色',
        }),
      ),
    );
  });
}

beforeEach(() => {
  n += 1;
  setActiveBook(`palette-test-${n}`);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  mount();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  setActiveBook(null);
});

describe('選色器關掉時才記進色庫', () => {
  it('拖動中不記', () => {
    drag('#203040');
    drag('#3366AA');
    expect(stored()).toBeUndefined();
  });

  it('拖完點外面（頁面收到下一次點擊）就記最後那一色', () => {
    drag('#203040');
    drag('#3366AA');
    act(() => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    expect(stored()).toEqual(['#3366AA', null, null, null, null]);
  });

  it('拖完選單直接收起來（元件卸載）也記得到', () => {
    drag('#3366AA');
    act(() => root.unmount());
    expect(stored()).toEqual(['#3366AA', null, null, null, null]);
    root = createRoot(host);
  });

  it('填滿後，新的顏色從第一格開始替換', () => {
    for (const c of ['#111111', '#222222', '#333333', '#444444', '#555555', '#777777']) {
      drag(c);
      act(() => {
        document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      });
    }
    expect(stored()).toEqual(['#777777', '#222222', '#333333', '#444444', '#555555']);
    // 畫面上也換了：第二排第一格是新的顏色
    const swatches = [...host.querySelectorAll<HTMLButtonElement>('button[title^="#"]')].map((b) => b.title);
    expect(swatches[0]).toBe('#777777');
  });
});
