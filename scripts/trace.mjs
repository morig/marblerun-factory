// Traceability checker CLI (DES-20): reads the spec, technical design, plan,
// manual checks and test files, writes docs/superpowers/traceability.md and
// prints the gaps. `--strict` exits 1 when there are any gaps.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildMatrix,
  extractDesign,
  extractManualChecks,
  extractRequirements,
  extractTasks,
  extractTestRefs,
  formatGap,
  renderMarkdown,
} from './trace-lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const SPEC = 'docs/superpowers/specs/2026-12-12-marblerun-factory-design.md';
const DESIGN = 'docs/superpowers/design/2026-12-12-marblerun-factory-technical-design.md';
const PLAN = 'docs/superpowers/plans/2026-12-12-marblerun-factory.md';
const MANUAL_CHECKS = 'docs/superpowers/manual-checks.md';
const OUTPUT = 'docs/superpowers/traceability.md';

// tests/trace/ tests the checker itself with made-up ids (e.g. [REQ-PHY-03]
// in fixtures), so it must not count as verification of the real requirements.
const CHECKER_TESTS = 'tests/trace/';

/** @param {string} rel */
function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

/**
 * Repo-relative, forward-slash paths of the files under `dir` ending in `suffix`.
 * A missing directory (e.g. e2e/ before Task 15) yields no files.
 * @param {string} dir
 * @param {string} suffix
 * @returns {string[]}
 */
function listFiles(dir, suffix) {
  const abs = path.join(root, dir);
  if (!fs.existsSync(abs)) return [];
  return fs
    .readdirSync(abs, { recursive: true })
    .map((entry) => `${dir}/${String(entry).split(path.sep).join('/')}`)
    .filter((p) => p.endsWith(suffix))
    .sort();
}

const testFiles = [...listFiles('tests', '.test.ts'), ...listFiles('e2e', '.spec.ts')]
  .filter((p) => !p.startsWith(CHECKER_TESTS))
  .map((p) => ({ path: p, text: read(p) }));

const matrix = buildMatrix({
  requirements: extractRequirements(read(SPEC)),
  design: extractDesign(read(DESIGN)),
  tasks: extractTasks(read(PLAN)),
  testRefs: extractTestRefs(testFiles),
  manualChecks: extractManualChecks(read(MANUAL_CHECKS)),
  fileExists: (p) => fs.existsSync(path.join(root, p)),
});

fs.writeFileSync(path.join(root, OUTPUT), renderMarkdown(matrix));

console.log(`requirements: ${matrix.rows.length}, gaps: ${matrix.gaps.length}`);
for (const gap of matrix.gaps) console.log(`  ${formatGap(gap)}`);

if (process.argv.includes('--strict') && matrix.gaps.length > 0) process.exitCode = 1;
