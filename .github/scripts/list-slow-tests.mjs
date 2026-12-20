import {appendFileSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const SLOW_SHARE = 0.6;

export function slowTests(report) {
  const rows = [];
  const visit = (suite, titles) => {
    // Playwright: a JSON report's top-level suites are files, titled with their paths.
    const titlePath = suite.file && suite.title === suite.file ? titles : [...titles, suite.title];
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests) {
        const first = test.results[0];
        if (first?.status !== 'passed' || first.duration <= SLOW_SHARE * test.timeout) continue;
        rows.push({
          spec: `${spec.file}:${spec.line}`,
          title: [...titlePath, spec.title].join(' › '),
          project: test.projectName,
          duration: first.duration,
          timeout: test.timeout,
        });
      }
    }
    for (const child of suite.suites ?? []) visit(child, titlePath);
  };
  for (const suite of report.suites) visit(suite, []);
  return rows.sort((a, b) => b.duration / b.timeout - a.duration / a.timeout);
}

const seconds = (ms) => `${(ms / 1000).toFixed(1)}s`;
const cell = (text) => text.replaceAll('|', '\\|');

export function summary(rows) {
  if (rows.length === 0) return 'No slow tests.\n';
  return [
    `### ${rows.length} slow ${rows.length === 1 ? 'test' : 'tests'}`,
    '',
    `${rows.length === 1 ? 'Its' : 'Each'} first try passed but used more than ${SLOW_SHARE * 100}% of its time limit.`,
    '',
    '| Spec | Test | Project | Duration | Limit |',
    '| --- | --- | --- | --- | --- |',
    ...rows.map(
      (row) =>
        `| ${[row.spec, row.title, row.project, seconds(row.duration), seconds(row.timeout)].map(cell).join(' | ')} |`,
    ),
    '',
  ].join('\n');
}

// GitHub Actions: shows at most 10 warning annotations per step.
const MAX_WARNINGS = 10;

// GitHub Actions: a workflow command's message reads % as the start of an escape.
const escapeCommandMessage = (text) => text.replaceAll('%', '%25');

export function annotations(rows) {
  const shown = rows.length > MAX_WARNINGS ? rows.slice(0, MAX_WARNINGS - 1) : rows;
  const messages = shown.map(
    (row) =>
      `${row.spec} ${row.title} in ${row.project} took ${seconds(row.duration)} of its ${seconds(row.timeout)} limit`,
  );
  if (shown.length < rows.length)
    messages.push(`${rows.length - shown.length} more slow tests are listed in the job summary`);
  return messages
    .map((message) => `::warning title=Slow web test::${escapeCommandMessage(message)}\n`)
    .join('');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [reportFile, summaryFile] = process.argv.slice(2);
  const rows = slowTests(JSON.parse(readFileSync(reportFile, 'utf8')));
  appendFileSync(summaryFile, summary(rows));
  process.stdout.write(annotations(rows));
}
