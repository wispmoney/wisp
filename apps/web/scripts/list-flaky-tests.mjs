import {readFileSync} from 'node:fs';

const report = JSON.parse(readFileSync(process.argv[2], 'utf8'));

const rows = [];
// CommonMark: a code span whose fence is longer than any backtick run inside shows its text as written, backslashes included.
const codeSpan = (text) => {
  const fence = '`'.repeat(Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length)) + 1);
  return `${fence} ${text} ${fence}`;
};

const failedAt = (error, specFile) => {
  if (!error?.location) return '';
  const {file, line} = error.location;
  const displayPath = file.endsWith(`/${specFile}`) ? specFile : file.split('/test/').pop();
  const code = (error.snippet ?? '')
    .split('\n')
    .find((text) => text.startsWith('>'))
    ?.replace(/^>\s*\d+\s*\|\s?/, '')
    .trim();
  return code ? `${displayPath}:${line} ${codeSpan(code)}` : `${displayPath}:${line}`;
};

const visit = (suite, titles) => {
  // Playwright: a JSON report's top-level suites are files, titled with their paths.
  const path = suite.file && suite.title === suite.file ? titles : [...titles, suite.title];
  for (const spec of suite.specs ?? []) {
    for (const test of spec.tests) {
      if (test.status !== 'flaky') continue;
      const error = test.results[0]?.error;
      const message = error?.message ?? '';
      rows.push({
        spec: `${spec.file}:${spec.line}`,
        title: [...path, spec.title].join(' › '),
        project: test.projectName,
        failedAt: failedAt(error, spec.file),
        error: codeSpan(
          message
            .replace(/\u001b\[[0-9;]*m/g, '')
            .trim()
            .split('\n')[0],
        ),
      });
    }
  }
  for (const child of suite.suites ?? []) visit(child, path);
};
for (const suite of report.suites) visit(suite, []);

const cell = (text) => text.replaceAll('|', '\\|');
if (rows.length === 0) {
  console.log('No flaky tests.');
} else {
  console.log(`### ${rows.length} flaky ${rows.length === 1 ? 'test' : 'tests'}\n`);
  console.log('Each failed at first and passed on a retry.\n');
  console.log('| Spec | Test | Project | Failed at | First error |');
  console.log('| --- | --- | --- | --- | --- |');
  for (const row of rows)
    console.log(
      `| ${[row.spec, row.title, row.project, row.failedAt, row.error].map(cell).join(' | ')} |`,
    );
}
