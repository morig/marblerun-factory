// Pure functions behind `npm run trace` (DES-20). No file system access here;
// scripts/trace.mjs reads the files and hands the text to these functions.

/**
 * @typedef {{ id: string, title: string, reqs: string[], modules: string[] }} DesignItem
 * @typedef {{ n: string, title: string, traces: string[] }} TaskItem
 * @typedef {{ id: string, reqs: string[], done: boolean }} ManualCheck
 * @typedef {{ id: string, text: string, des: string[], tasks: string[], tests: string[], manual: string[] }} MatrixRow
 * @typedef {{ id: string, missing: 'design' | 'task' | 'verification' }
 *   | { id: string, missing: 'module', path: string }} Gap
 * @typedef {{ rows: MatrixRow[], gaps: Gap[] }} Matrix
 * @typedef {{
 *   requirements: Map<string, string>,
 *   design: DesignItem[],
 *   tasks: TaskItem[],
 *   testRefs: Map<string, string[]>,
 *   manualChecks: ManualCheck[],
 *   fileExists: (path: string) => boolean,
 * }} MatrixInput
 */

// Bracketed form: how requirements are defined in the spec and referenced from tests.
const BRACKETED_ID = /\[((?:REQ-[A-Z]{3}|AG)-\d{2})\]/g;
// Bare form: how ids are listed on design, plan and manual-check lines.
const PLAIN_ID = /\b((?:REQ-[A-Z]{3}|AG|DES)-\d{2})\b/g;

/**
 * @template T
 * @param {T[]} items
 * @returns {T[]}
 */
function unique(items) {
  return [...new Set(items)];
}

/**
 * Every id in the text, in order of appearance, without duplicates.
 * @param {string} text
 * @returns {string[]}
 */
function idsIn(text) {
  return unique([...text.matchAll(PLAIN_ID)].map((m) => m[1]));
}

/**
 * Requirement ids (REQ / AG) only; DES ids are dropped.
 * @param {string} text
 * @returns {string[]}
 */
function requirementIdsIn(text) {
  return idsIn(text).filter((id) => !id.startsWith('DES-'));
}

/**
 * Lines of the text that are outside fenced code blocks.
 * @param {string} text
 * @returns {string[]}
 */
function proseLines(text) {
  /** @type {string[]} */
  const lines = [];
  /** @type {{ char: string, length: number } | null} */
  let fence = null;
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
    if (m) {
      const char = m[1][0];
      const length = m[1].length;
      if (fence === null) {
        fence = { char, length };
        continue;
      }
      if (char === fence.char && length >= fence.length && m[2].trim() === '') {
        fence = null;
        continue;
      }
    }
    if (fence === null) lines.push(line);
  }
  return lines;
}

/**
 * Split the text into sections that start at a line matching `headingRe`
 * and end at the next markdown heading or horizontal rule.
 * @param {string} text
 * @param {RegExp} headingRe  must not have the g flag
 * @returns {{ match: RegExpExecArray, lines: string[] }[]}
 */
function sections(text, headingRe) {
  /** @type {{ match: RegExpExecArray, lines: string[] }[]} */
  const result = [];
  /** @type {{ match: RegExpExecArray, lines: string[] } | null} */
  let current = null;
  for (const line of proseLines(text)) {
    const m = headingRe.exec(line);
    if (m) {
      current = { match: m, lines: [] };
      result.push(current);
    } else if (/^#{1,6}\s/.test(line) || /^-{3,}\s*$/.test(line)) {
      current = null;
    } else if (current) {
      current.lines.push(line);
    }
  }
  return result;
}

/**
 * Requirement definitions: the first `[REQ-xxx-nn]` / `[AG-nn]` of each id
 * in the spec, mapped to the rest of that line (without `**`).
 * @param {string} specText
 * @returns {Map<string, string>}
 */
export function extractRequirements(specText) {
  /** @type {Map<string, string>} */
  const defs = new Map();
  for (const line of proseLines(specText)) {
    for (const m of line.matchAll(BRACKETED_ID)) {
      const id = m[1];
      if (defs.has(id)) continue;
      const rest = line.slice((m.index ?? 0) + m[0].length);
      defs.set(id, rest.replace(/\*\*/g, '').trim());
    }
  }
  return defs;
}

/**
 * Design elements: each `### DES-nn title` heading with its `- 要件:` and
 * `- モジュール:` lines. Prose in the 要件 value (e.g. `（全要件）`) is ignored.
 * @param {string} text
 * @returns {DesignItem[]}
 */
export function extractDesign(text) {
  return sections(text, /^###\s+(DES-\d{2})\s+(.*?)\s*$/).map(({ match, lines }) => {
    /** @type {string[]} */
    const reqs = [];
    /** @type {string[]} */
    const modules = [];
    for (const line of lines) {
      const req = /^\s*-\s*要件\s*[:：]\s*(.*)$/.exec(line);
      if (req) reqs.push(...requirementIdsIn(req[1].replace(/（[^）]*）/g, '')));
      const mod = /^\s*-\s*モジュール\s*[:：]\s*(.*)$/.exec(line);
      if (mod) modules.push(...[...mod[1].matchAll(/`([^`]+)`/g)].map((m) => m[1].trim()));
    }
    return { id: match[1], title: match[2], reqs: unique(reqs), modules: unique(modules) };
  });
}

/**
 * Plan tasks: each `### Task N: title` heading with the ids on its `**Traces:**` line.
 * N is alphanumeric with at least one digit (`3`, `8b`, `2.1`) and is kept as written.
 * Tasks keep the order in which they appear in the plan.
 * @param {string} text
 * @returns {TaskItem[]}
 */
export function extractTasks(text) {
  return sections(text, /^###\s+Task\s+((?=[0-9A-Za-z.]*\d)[0-9A-Za-z.]+)\s*[:：]\s*(.*?)\s*$/).map(({ match, lines }) => {
    /** @type {string[]} */
    const traces = [];
    for (const line of lines) {
      const m = /^\s*\*\*Traces:\*\*\s*(.*)$/.exec(line);
      if (m) traces.push(...idsIn(m[1]));
    }
    return { n: match[1], title: match[2], traces: unique(traces) };
  });
}

/**
 * For each id written in brackets in a test file, the files that mention it.
 * @param {{ path: string, text: string }[]} files
 * @returns {Map<string, string[]>}
 */
export function extractTestRefs(files) {
  /** @type {Map<string, string[]>} */
  const refs = new Map();
  for (const { path, text } of files) {
    for (const m of text.matchAll(BRACKETED_ID)) {
      const paths = refs.get(m[1]) ?? [];
      if (!paths.includes(path)) paths.push(path);
      refs.set(m[1], paths);
    }
  }
  return refs;
}

/**
 * Manual checks: `- [ ] [MC-nn] (ID, ...) text` lines.
 * @param {string} text
 * @returns {ManualCheck[]}
 */
export function extractManualChecks(text) {
  /** @type {ManualCheck[]} */
  const checks = [];
  for (const line of proseLines(text)) {
    const m = /^\s*-\s*\[([ xX])\]\s*\[(MC-\d{2})\]\s*(?:\(([^)]*)\))?/.exec(line);
    if (m) checks.push({ id: m[2], reqs: requirementIdsIn(m[3] ?? ''), done: m[1] !== ' ' });
  }
  return checks;
}

/**
 * Link each requirement to the design, tasks, tests and manual checks that
 * mention it, and list what is missing. Gaps come per requirement in the order
 * design, task, verification, then module files that do not exist.
 * @param {MatrixInput} input
 * @returns {Matrix}
 */
export function buildMatrix({ requirements, design, tasks, testRefs, manualChecks, fileExists }) {
  /** @type {MatrixRow[]} */
  const rows = [...requirements].map(([id, text]) => ({
    id,
    text,
    des: design.filter((d) => d.reqs.includes(id)).map((d) => d.id),
    tasks: tasks.filter((t) => t.traces.includes(id)).map((t) => t.n),
    tests: [...(testRefs.get(id) ?? [])],
    manual: manualChecks.filter((c) => c.reqs.includes(id)).map((c) => c.id),
  }));

  /** @type {Gap[]} */
  const gaps = [];
  for (const row of rows) {
    if (row.des.length === 0) gaps.push({ id: row.id, missing: 'design' });
    if (row.tasks.length === 0) gaps.push({ id: row.id, missing: 'task' });
    if (row.tests.length === 0 && row.manual.length === 0) gaps.push({ id: row.id, missing: 'verification' });
  }
  for (const d of design) {
    for (const path of d.modules) {
      if (!fileExists(path)) gaps.push({ id: d.id, missing: 'module', path });
    }
  }
  return { rows, gaps };
}

/**
 * One line describing a gap.
 * @param {Gap} gap
 * @returns {string}
 */
export function formatGap(gap) {
  switch (gap.missing) {
    case 'design':
      return `${gap.id}: 設計の「要件:」に載っていない`;
    case 'task':
      return `${gap.id}: 計画のどのタスクの Traces にもない`;
    case 'verification':
      return `${gap.id}: 自動テストも手動確認もない`;
    case 'module':
      return `${gap.id}: モジュールのファイルがない: ${gap.path}`;
  }
}

/**
 * The traceability table and the list of gaps, as markdown.
 * @param {Matrix} matrix
 * @returns {string}
 */
export function renderMarkdown({ rows, gaps }) {
  /** @param {string} s */
  const escape = (s) => s.replace(/\|/g, '\\|');
  /** @param {string[]} items */
  const cell = (items) => (items.length === 0 ? '-' : items.map(escape).join(', '));

  const lines = [
    '# トレーサビリティ対応表',
    '',
    'このファイルは `npm run trace` が生成する。手で編集しない。',
    '',
    `要件: ${rows.length}、抜け: ${gaps.length}`,
    '',
    '| ID | 要件 | 設計 | タスク | 自動テスト | 手動確認 |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows.map(
      (r) =>
        `| ${r.id} | ${escape(r.text)} | ${cell(r.des)} | ${cell(r.tasks)} | ${cell(r.tests.map((t) => `\`${t}\``))} | ${cell(r.manual)} |`,
    ),
    '',
    '## 抜け',
    '',
    ...(gaps.length === 0 ? ['なし'] : gaps.map((g) => `- ${formatGap(g)}`)),
    '',
  ];
  return lines.join('\n');
}
