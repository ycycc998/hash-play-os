import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const resultsPath = resolve(root, 'artifacts/vitest-results.json');

let report;
try {
  report = JSON.parse(await readFile(resultsPath, 'utf8'));
} catch (error) {
  console.error(`[test-summary] Unable to read ${resultsPath}: ${error.message}`);
  process.exit(1);
}

const passed = report.numPassedTests ?? 0;
const failed = report.numFailedTests ?? 0;
const skipped = report.numPendingTests ?? 0;
const total = report.numTotalTests ?? passed + failed + skipped;
const suites = report.testResults?.length ?? 0;
const durationMs = report.testResults?.reduce((sum, suite) => sum + (suite.endTime ?? 0) - (suite.startTime ?? 0), 0) ?? 0;
const success = Boolean(report.success) && failed === 0;

const lines = [];
lines.push('# HASH PLAY OS — Test Summary');
lines.push('');
lines.push(`- Result: **${success ? 'PASS' : 'FAIL'}**`);
lines.push(`- Generated: ${new Date().toISOString()}`);
lines.push(`- Test files: ${suites}`);
lines.push(`- Tests: ${passed} passed, ${failed} failed, ${skipped} skipped (${total} total)`);
lines.push(`- Duration: ${durationMs} ms`);
lines.push('');
lines.push('| Test file | Passed | Failed | Duration (ms) |');
lines.push('| --- | ---: | ---: | ---: |');

for (const suite of report.testResults ?? []) {
  const relative = suite.name.replace(`${root}/`, '');
  const suitePassed = suite.assertionResults?.filter((item) => item.status === 'passed').length ?? 0;
  const suiteFailed = suite.assertionResults?.filter((item) => item.status === 'failed').length ?? 0;
  const suiteDuration = (suite.endTime ?? 0) - (suite.startTime ?? 0);
  lines.push(`| ${relative} | ${suitePassed} | ${suiteFailed} | ${suiteDuration} |`);
}

lines.push('');
const summary = lines.join('\n');
await mkdir(dirname(resultsPath), { recursive: true });
await writeFile(resolve(root, 'artifacts/test-summary.md'), summary, 'utf8');

console.log('');
console.log('[test-summary] ' + (success ? 'PASS' : 'FAIL') + ` — ${passed} passed, ${failed} failed, ${skipped} skipped in ${suites} files`);
console.log('[test-summary] Wrote artifacts/test-summary.md');
if (!success) process.exit(1);
