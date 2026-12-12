import { describe, it, expect } from 'vitest';
import { extractRequirements, extractDesign, extractTasks, extractTestRefs, extractManualChecks, buildMatrix, renderMarkdown } from '../../scripts/trace-lib.mjs';

describe('trace-lib edge cases', () => {
  it('ignores fenced code blocks', () => {
    const fence = '```';
    const plan = `### Task 1: a\n\n**Traces:** DES-01\n\n${fence}md\n### Task 9: fake\n**Traces:** DES-09\n${fence}\n\n**Traces:** REQ-TEC-01\n`;
    expect(extractTasks(plan)).toEqual([{ n: '1', title: 'a', traces: ['DES-01', 'REQ-TEC-01'] }]);
    expect(extractRequirements(`${fence}\n- **[REQ-GEN-01]** fake\n${fence}\n- **[REQ-GEN-01]** real`).get('REQ-GEN-01')).toBe('real');
  });
  it('accepts CRLF line endings', () => {
    expect(extractTasks('### Task 2: b\r\n\r\n**Traces:** DES-02, AG-01\r\n')).toEqual([{ n: '2', title: 'b', traces: ['DES-02', 'AG-01'] }]);
    expect(extractManualChecks('- [x] [MC-01] (REQ-ENV-04)\r\n')).toEqual([{ id: 'MC-01', reqs: ['REQ-ENV-04'], done: true }]);
  });
  it('ignores ids inside full-width parentheses and stops a section at a rule', () => {
    const d = '### DES-01 a\n\n- 要件: REQ-PHY-03（AG-01 の補足）, AG-03\n\n---\n\n- 要件: REQ-GEN-01\n- モジュール: `src/x.ts`\n';
    expect(extractDesign(d)).toEqual([{ id: 'DES-01', title: 'a', reqs: ['REQ-PHY-03', 'AG-03'], modules: [] }]);
  });
  it('lists a test file once per id', () => {
    const m = extractTestRefs([{ path: 'tests/a.test.ts', text: "it('[AG-01] a'); it('[AG-01] b');" }]);
    expect(m.get('AG-01')).toEqual(['tests/a.test.ts']);
  });
  it('counts a manual check as verification and renders no gaps as なし', () => {
    const m = buildMatrix({
      requirements: new Map([['AG-01', 'a | b']]),
      design: [{ id: 'DES-04', title: 't', reqs: ['AG-01'], modules: ['src/y.ts'] }],
      tasks: [{ n: '3', title: 't', traces: ['AG-01'] }],
      testRefs: new Map(),
      manualChecks: [{ id: 'MC-03', reqs: ['AG-01'], done: false }],
      fileExists: () => true,
    });
    expect(m.gaps).toEqual([]);
    const md = renderMarkdown(m);
    expect(md).toContain('| AG-01 | a \\| b | DES-04 | 3 | - | MC-03 |');
    expect(md).toContain('## 抜け\n\nなし');
  });
});
