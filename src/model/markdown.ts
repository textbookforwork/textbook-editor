import { newId } from './ids';
import { parseInline } from './inline';
import { mergeSpans } from './spans';
import { ensureUniqueDocIds, withoutModules } from './document';
import { footnotesToWordNotes } from './wordNotes';
import type {
  InlineSpan,
  Block,
  Doc,
  DocMeta,
  DocSettings,
  Footnote,
  Row,
  TextRole,
} from './types';

/**
 * md 匯入。對應《教科書 md 標記規格》。
 *
 * 四層標題與文字角色一一對應，兩份文件用同一套詞彙：
 *   #    課    → lessonTitle
 *   ##   區塊  → sectionTitle
 *   ###  項    → itemTitle
 *   #### 子項  → subItemTitle
 */

const HEADING_BY_LEVEL: Record<number, TextRole> = {
  1: 'lessonTitle',
  2: 'sectionTitle',
  3: 'itemTitle',
  4: 'subItemTitle',
};

export type ImportOptions = {
  /**
   * 自動切頁：在每個「章」（`#`）與「區塊」（`##`）前面放一條換頁線（整份第一列除外）。
   * frontmatter 的 pagebreak 白名單只管 `##`，章一律換頁。
   *
   * 只切區塊，不切「項」——一課通常有 5 個區塊但十幾個項，
   * 每個項都切會得到二十幾頁，而有些項只有一張照片。
   *
   * 這只是起手式，之後放在哪裡完全由使用者決定。
   */
  autoPageBreak: boolean;
};

export type ImportResult = {
  rows: Row[];
  meta: DocMeta;
  settings: Partial<DocSettings>;
  footnotes: Footnote[];
  title: string;
  /** 沒有對應規則、被當成內文處理的行。用來檢查格式有沒有寫錯。 */
  unrecognized: string[];
  /**
   * 認得出來、但 MVP 刻意不實作的指令（例如區塊層級的 @排版）。
   * 跟 unrecognized 分開，因為這兩者的意義不同：一個是格式寫錯，
   * 一個是我們決定不做。交接時要說明的是這一份。
   */
  skipped: string[];
};

// ── frontmatter ──────────────────────────────────────────
function parseFrontmatter(src: string): {
  meta: DocMeta;
  settings: Partial<DocSettings>;
  title: string;
  rest: string;
  /** 只在這幾個 `##` 前面換頁（frontmatter 的 `pagebreak:`，逗號分隔）。沒寫＝每個 `##` 都換。 */
  breakAt?: Set<string>;
} {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(src);
  if (!m) return { meta: {}, settings: {}, title: '', rest: src };

  const fields: Record<string, string> = {};
  for (const line of m[1].split('\n')) {
    const kv = /^([a-zA-Z_]+):\s*(.*)$/.exec(line);
    if (kv) fields[kv[1]] = kv[2].replace(/\s+#.*$/, '').trim();
  }

  const range = /\[\s*(\d+)\s*,\s*(\d+)\s*\]/.exec(fields.page ?? '');
  return {
    title: fields.title ?? '',
    // 方向、版型都是寫了才覆寫：沒寫的話沿用目前的設定。範例都明寫，切換範例時才不會殘留上一份的
    settings: {
      ...(fields.direction === '直排' ? { writingMode: 'vertical' as const } : {}),
      ...(fields.direction === '橫排' ? { writingMode: 'horizontal' as const } : {}),
      ...(fields.layout === '自動切頁' ? { layout: 'paged' as const } : {}),
      ...(fields.layout === '流式排版' ? { layout: 'flow' as const } : {}),
    },
    meta: {
      sourceId: fields.id,
      publisher: fields.publisher,
      stage: fields.stage,
      grade: fields.grade,
      term: fields.term,
      subject: fields.subject,
      unit: fields.unit,
      printPageRange: range ? [Number(range[1]), Number(range[2])] : undefined,
    },
    rest: src.slice(m[0].length),
    ...(fields.pagebreak
      ? { breakAt: new Set(fields.pagebreak.split(/[,，、]/).map((x) => x.trim()).filter(Boolean)) }
      : {}),
  };
}

// ── 單行指令 ─────────────────────────────────────────────
const RE = {
  heading: /^(#{1,4})\s+(.*)$/,
  image: /^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)$/,
  dialogue: /@對話\[([^\]]*)\]\{([^}]*)\}/g,
  printPage: /^@頁\[(\d+)\]$/,
  reference: /^@參照\[([^\]]*)\]\{([^}]*)\}$/,
  link: /^@連結\[([^\]]*)\]\(([^)]+)\)(\{QR\})?$/,
  audio: /^@音檔\[([^\]]*)\]\(([^)]+)\)$/,
  video: /^@影片\[([^\]]*)\]\(([^)]+)\)(?:\{字幕=([^}]+)\})?$/,
  label: /^@題型\[([^\]]*)\]$/,
  module: /^@模組\[([^\]]*)\]\(([^)]+)\)(?:\{([^}]*)\})?$/,
  /** 題目：`1. @題型[標籤] 題幹`，後面接縮排的 `- (A) 選項`。 */
  questionStem: /^(\d+)\.\s*(?:@題型\[([^\]]*)\]\s*)?(.*)$/,
  questionOption: /^\s*-\s*[（(]([A-Za-z])[）)]\s*(.*)$/,
  /** 區塊層級的方向覆蓋。MVP 不做，讀到就跳過並記錄。 */
  writingOverride: /^@排版\[([^\]]*)\]$/,
  footnoteDef: /^\[\^([^\]]+)\]:\s*(\S+)\s+([\s\S]*)$/,
  tableRow: /^\|(.+)\|$/,
  tableSep: /^\|[\s:|-]+\|$/,
};

const stripIndent = (s: string) => s.replace(/^[　\s]+/, '');

/** `標示=魏晉南北朝,寬=full` → { 標示: '魏晉南北朝', 寬: 'full' } */
function parseParams(raw?: string): Record<string, string> | undefined {
  if (!raw) return undefined;
  const out: Record<string, string> = {};
  for (const part of raw.split(',')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

const cells = (line: string) =>
  line.slice(1, -1).split('|').map((c) => c.trim());

export function parseMarkdown(src: string, opts: ImportOptions): ImportResult {
  // Windows 存的 md 是 \r\n：留著 \r 的話 frontmatter 的 --- 對不上，書目資料整段變成內文
  const { meta, settings, title, rest, breakAt } = parseFrontmatter(src.replace(/\r\n?/g, '\n'));
  const rows: Row[] = [];
  const footnotes: Footnote[] = [];
  const unrecognized: string[] = [];
  const skipped: string[] = [];

  /** 下一列要帶的錨點、標籤與書寫方向。@頁、@題型、@排版 都是「標在下一段內容上」。 */
  let pendingPrintPage: number | undefined;
  let pendingLabel: string | undefined;
  let pendingWritingMode: 'horizontal' | 'vertical' | undefined;

  const push = (blocks: Block[], breakBefore = false) => {
    if (blocks.length === 0) return;
    if (pendingLabel) {
      blocks[0] = { ...blocks[0], label: pendingLabel };
      pendingLabel = undefined;
    }
    rows.push({
      id: newId('row'),
      breakBefore,
      printPage: pendingPrintPage,
      columns: [{ id: newId('col'), widthPct: 100, blocks }],
    });
    pendingPrintPage = undefined;
  };

  const text = (raw: string, role: TextRole): Block => {
    const writingMode = pendingWritingMode;
    pendingWritingMode = undefined;
    return {
      id: newId('blk'),
      type: 'text',
      role,
      ...(writingMode ? { writingMode } : {}),
      popups: [],
      spans: parseInline(raw),
    };
  };

  const chunks = rest.replace(/\r\n?/g, '\n').split(/\n{2,}/);

  for (const rawChunk of chunks) {
    const chunk = rawChunk.trim();
    if (!chunk) continue;
    const lines = chunk.split('\n').map((l) => l.trim()).filter(Boolean);

    // 表格：整段都是 | 開頭
    if (lines.length >= 2 && lines.every((l) => RE.tableRow.test(l))) {
      const body = lines.filter((l) => !RE.tableSep.test(l));
      const grid = body.map(cells);
      push([
        {
          id: newId('blk'),
          type: 'table',
          rows: grid.length,
          cols: Math.max(...grid.map((r) => r.length)),
          cells: grid,
          hasHeader: lines.some((l) => RE.tableSep.test(l)),
          popups: [],
        },
      ]);
      continue;
    }

    // 注釋定義可能整段都是
    if (lines.every((l) => RE.footnoteDef.test(l))) {
      for (const line of lines) {
        const f = RE.footnoteDef.exec(line)!;
        footnotes.push({ id: f[1], term: f[2], body: f[3].trim() });
      }
      continue;
    }

    // 一段裡可能有多個對話框
    if (lines.every((l) => l.startsWith('@對話['))) {
      const blocks: Block[] = [];
      for (const m of chunk.matchAll(RE.dialogue)) {
        blocks.push({
          id: newId('blk'),
          type: 'dialogue',
          speaker: m[1],
          text: m[2],
          popups: [],
        });
      }
      for (const b of blocks) push([b]);
      continue;
    }

    // 題目：一段裡是「N. 題幹」加上縮排的「- (A) 選項」
    if (RE.questionStem.test(lines[0]) && lines.some((l) => RE.questionOption.test(l))) {
      const stem = RE.questionStem.exec(lines[0])!;
      const options: { key: string; text: InlineSpan[] }[] = [];
      for (const l of lines.slice(1)) {
        const o = RE.questionOption.exec(l);
        if (o) options.push({ key: o[1].toUpperCase(), text: parseInline(o[2]) });
      }
      const stemText = stem[3];
      push([
        {
          id: newId('blk'),
          type: 'question',
          number: stem[1],
          questionType: stem[2] || pendingLabel,
          stem: parseInline(stemText),
          options,
          multiple: /多選/.test(stemText),
          popups: [],
        },
      ]);
      pendingLabel = undefined;
      continue;
    }

    // 其餘一段一列
    const line = lines.join('');
    let m: RegExpExecArray | null;

    if ((m = RE.heading.exec(line))) {
      const role = HEADING_BY_LEVEL[m[1].length];
      // 自動切頁：每個章（`#`）前一定換頁；區塊（`##`）照 pagebreak 白名單，沒寫就每個都換
      // （例如題解、課文接在標題頁後面）。整份第一列前面的換頁線在最後拿掉
      const breakHere =
        role === 'lessonTitle' || (role === 'sectionTitle' && (!breakAt || breakAt.has(m[2].trim())));
      push([text(m[2], role)], opts.autoPageBreak && breakHere);
      continue;
    }
    if ((m = RE.printPage.exec(line))) {
      pendingPrintPage = Number(m[1]);
      continue;
    }
    if ((m = RE.label.exec(line))) {
      pendingLabel = m[1];
      continue;
    }
    if ((m = RE.writingOverride.exec(line))) {
      if (m[1] === '橫排') pendingWritingMode = 'horizontal';
      else if (m[1] === '直排') pendingWritingMode = 'vertical';
      else skipped.push(line);
      continue;
    }
    if ((m = RE.image.exec(line))) {
      const caption = m[3] ?? '';
      push([
        {
          id: newId('blk'),
          type: 'image',
          assetId: m[2],
          alt: m[1],
          caption,
          hasCaption: Boolean(caption.trim()),
          aspectRatio: 1.5,
          popups: [],
        },
      ]);
      continue;
    }
    if ((m = RE.reference.exec(line))) {
      push([{ id: newId('blk'), type: 'reference', target: m[1], pages: m[2], popups: [] }]);
      continue;
    }
    if ((m = RE.link.exec(line))) {
      push([
        {
          id: newId('blk'),
          type: 'web',
          url: m[2],
          title: m[1],
          presentation: m[3] ? 'qr' : 'bookmark',
          popups: [],
        },
      ]);
      continue;
    }
    if ((m = RE.audio.exec(line))) {
      push([{ id: newId('blk'), type: 'audio', assetId: m[2], title: m[1], popups: [] }]);
      continue;
    }
    if ((m = RE.video.exec(line))) {
      push([
        {
          id: newId('blk'),
          type: 'video',
          source: 'upload',
          ref: m[2],
          title: m[1],
          captionsRef: m[3],
          popups: [],
        },
      ]);
      continue;
    }
    if ((m = RE.module.exec(line))) {
      push([
        {
          id: newId('blk'),
          type: 'module',
          moduleKind: m[2],
          title: m[1],
          params: parseParams(m[3]),
          popups: [],
        },
      ]);
      continue;
    }
    if (line.startsWith('>')) {
      push([text(lines.map((l) => l.replace(/^>\s?/, '')).join(''), 'annotation')]);
      continue;
    }
    if (line.startsWith('@')) {
      unrecognized.push(line);
      continue;
    }

    const body = stripIndent(lines.map(stripIndent).join(''));
    // 紙本換頁把一段課文切成兩塊（`@頁[115]` 前後各一半）：頁碼標記後面、沒有段首縮排的文字
    // 是上一段的後半，併回去——段落就是段落，不會因為紙本在哪裡換頁而變成兩段
    const last = rows[rows.length - 1];
    const prev = last?.columns.length === 1 && last.columns[0].blocks.length === 1 ? last.columns[0].blocks[0] : null;
    if (
      pendingPrintPage !== undefined &&
      !/^[　\s]/.test(rawChunk) &&
      prev?.type === 'text' &&
      prev.role === 'body'
    ) {
      last.columns[0].blocks[0] = { ...prev, spans: mergeSpans([...prev.spans, ...parseInline(body)]) };
      // 紙本頁碼的錨點不丟：那一頁就是從這一段中間開始的，掛在這一段上（它原本沒有錨點才掛）
      if (last.printPage == null) rows[rows.length - 1] = { ...last, printPage: pendingPrintPage };
      pendingPrintPage = undefined;
      continue;
    }
    push([text(body, 'body')]);
  }

  if (rows.length > 0) rows[0] = { ...rows[0], breakBefore: false };
  return { rows, meta, settings, footnotes, title, unrecognized, skipped };
}

/** 把匯入結果套進一份文件。 */
export function applyImport(doc: Doc, result: ImportResult): Doc {
  // 注釋直接變成生字詞的註釋（同一串號碼），見 wordNotes.ts
  return footnotesToWordNotes(withoutModules(ensureUniqueDocIds({
    ...doc,
    title: result.title || doc.title,
    settings: { ...doc.settings, ...result.settings },
    meta: { ...doc.meta, ...result.meta },
    rows: result.rows,
    footnotes: result.footnotes,
  })));
}
