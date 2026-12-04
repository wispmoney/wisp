// Prints each page's median LCP, CLS and TBT next to its budget, as a job summary on CI. `lhci assert` decides
// pass or fail; this fails only when a page was not the one asked for, such as a signed-in page that landed on /login,
// or has no budget.
import {appendFileSync, readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';

const [dir = '.lighthouseci'] = process.argv.slice(2);
const {assertMatrix} = JSON.parse(
  readFileSync(new URL('./lighthouserc.json', import.meta.url), 'utf8'),
).ci.assert;
const METRICS = [
  ['largest-contentful-paint', 'LCP'],
  ['cumulative-layout-shift', 'CLS'],
  ['total-blocking-time', 'TBT'],
];

// The same median as `lhci assert` with `aggregationMethod: "median"`.
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor((sorted.length - 1) / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle] + sorted[middle + 1]) / 2;
};
const format = (auditId, value) =>
  auditId === 'cumulative-layout-shift' ? value.toFixed(3) : `${Math.round(value)} ms`;

const runsByPath = new Map();
const errors = [];
for (const file of readdirSync(dir).filter((name) => /^lhr-.*\.json$/.test(name))) {
  const lhr = JSON.parse(readFileSync(join(dir, file), 'utf8'));
  const path = new URL(lhr.requestedUrl).pathname;
  // `lhci assert` picks a page's budget by its final URL, so a page that ends anywhere else, even with a query
  // string added, would be checked against another budget or none.
  if (lhr.finalDisplayedUrl !== lhr.requestedUrl) {
    const {pathname, search} = new URL(lhr.finalDisplayedUrl);
    errors.push(`${path} landed on ${pathname}${search}`);
  }
  if (lhr.runtimeError) errors.push(`${path}: ${lhr.runtimeError.code}`);
  runsByPath.set(path, [...(runsByPath.get(path) ?? []), lhr]);
}

const rows = [...runsByPath].map(([path, lhrs]) => {
  const {requestedUrl} = lhrs[0];
  const {assertions} =
    assertMatrix.find(({matchingUrlPattern}) =>
      new RegExp(matchingUrlPattern).test(requestedUrl),
    ) ?? {};
  if (!assertions) {
    errors.push(`${path} has no budget`);
    return `| ${path} | ${lhrs.length} | ${METRICS.map(() => 'no budget').join(' | ')} |`;
  }
  const cells = METRICS.map(([auditId]) => {
    const value = median(lhrs.map((lhr) => lhr.audits[auditId].numericValue));
    const budget = assertions[auditId][1].maxNumericValue;
    return `${format(auditId, value)} ${value > budget ? '❌' : '✅'} / ${format(auditId, budget)}`;
  });
  return `| ${path} | ${lhrs.length} | ${cells.join(' | ')} |`;
});
const summary = [
  '### Lighthouse: median against budget',
  '',
  `| Page | Runs | ${METRICS.map(([, name]) => name).join(' | ')} |`,
  `| --- | --- | ${METRICS.map(() => '---').join(' | ')} |`,
  ...rows,
  ...errors.map((error) => `\n**Failed:** ${error}`),
];

for (const error of errors) console.log(`::error title=Lighthouse::${error}`);
if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary.join('\n')}\n`);
else console.log(summary.join('\n'));
if (errors.length) process.exitCode = 1;
