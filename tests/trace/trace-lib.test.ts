import { describe, it, expect } from 'vitest';
import { extractRequirements, extractDesign, extractTasks, extractTestRefs, extractManualChecks, buildMatrix, renderMarkdown } from '../../scripts/trace-lib.mjs';

describe('trace-lib', () => {
  it('extracts REQ and AG definitions only', () => {
    const r = extractRequirements('- **[REQ-PHY-03]** マーブル同士は衝突しない\n- **[AG-02]** 食い違う\n- **[GOAL-01]** x\n- 参照（→ REQ-PHY-03）');
    expect([...r.keys()]).toEqual(['REQ-PHY-03', 'AG-02']);
    expect(r.get('REQ-PHY-03')).toBe('マーブル同士は衝突しない');
  });
  it('reads 要件 and モジュール lines under DES headings', () => {
    const d = '### DES-05 物理ワールド\n\n- 要件: REQ-PHY-03, AG-03\n- モジュール: `src/physics/world.ts`, `src/physics/rapier.ts`\n\n### DES-20 トレーサビリティ\n\n- 要件: （全要件）\n- モジュール: `scripts/trace.mjs`';
    expect(extractDesign(d)).toEqual([
      { id: 'DES-05', title: '物理ワールド', reqs: ['REQ-PHY-03', 'AG-03'], modules: ['src/physics/world.ts', 'src/physics/rapier.ts'] },
      { id: 'DES-20', title: 'トレーサビリティ', reqs: [], modules: ['scripts/trace.mjs'] },
    ]);
  });
  it('reads the Traces line of each task', () => {
    expect(extractTasks('### Task 4: 物理ワールド\n\n**Traces:** DES-05, REQ-PHY-03, AG-03\n'))
      .toEqual([{ n: '4', title: '物理ワールド', traces: ['DES-05', 'REQ-PHY-03', 'AG-03'] }]);
  });
  it('accepts task ids with letters such as 8b', () => {
    expect(extractTasks('### Task 8b: x\n\n**Traces:** DES-02, REQ-CRS-02\n').map(t => [t.n, t.traces])).toEqual([['8b', ['DES-02', 'REQ-CRS-02']]]);
  });
  it('keeps tasks in plan order and takes ids like 2.1, but not headings without a digit', () => {
    const plan = '### Task 8: a\n**Traces:** DES-08\n\n### Task 8b: b\n**Traces:** DES-09\n\n### Task 9: c\n**Traces:** DES-10\n\n### Task 2.1: d\n\n### Task x: e\n';
    expect(extractTasks(plan).map(t => t.n)).toEqual(['8', '8b', '9', '2.1']);
  });
  it('maps ids found in test files to the files', () => {
    const m = extractTestRefs([
      { path: 'tests/a.test.ts', text: "it('[REQ-PHY-03] pass', () => {})" },
      { path: 'e2e/b.spec.ts', text: "test('[REQ-PHY-03][AG-03] x', async () => {})" },
    ]);
    expect(m.get('REQ-PHY-03')).toEqual(['tests/a.test.ts', 'e2e/b.spec.ts']);
    expect(m.get('AG-03')).toEqual(['e2e/b.spec.ts']);
  });
  it('reads manual checks with their ids and state', () => {
    expect(extractManualChecks('- [ ] [MC-04] (REQ-RAC-10) 音\n- [x] [MC-05] (REQ-TEC-05, AG-01) url'))
      .toEqual([{ id: 'MC-04', reqs: ['REQ-RAC-10'], done: false }, { id: 'MC-05', reqs: ['REQ-TEC-05', 'AG-01'], done: true }]);
  });
  it('reports missing design, task, verification and module files', () => {
    const m = buildMatrix({
      requirements: new Map([['REQ-PHY-01', 'a'], ['REQ-PHY-02', 'b']]),
      design: [{ id: 'DES-05', title: 't', reqs: ['REQ-PHY-01', 'REQ-PHY-02'], modules: ['src/x.ts'] }],
      tasks: [{ n: '4', title: 't', traces: ['DES-05', 'REQ-PHY-01'] }],
      testRefs: new Map([['REQ-PHY-01', ['tests/x.test.ts']]]),
      manualChecks: [],
      fileExists: () => false,
    });
    expect(m.gaps).toEqual([
      { id: 'REQ-PHY-02', missing: 'task' },
      { id: 'REQ-PHY-02', missing: 'verification' },
      { id: 'DES-05', missing: 'module', path: 'src/x.ts' },
    ]);
    expect(m.rows[0]).toEqual({ id: 'REQ-PHY-01', text: 'a', des: ['DES-05'], tasks: ['4'], tests: ['tests/x.test.ts'], manual: [] });
    expect(renderMarkdown(m)).toContain('| REQ-PHY-01 |');
  });
});
