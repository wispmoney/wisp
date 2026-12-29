import {appendFileSync, readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';

const [dir = '.lighthouseci'] = process.argv.slice(2);
const {assertMatrix} = JSON.parse(
  readFileSync(new URL('./lighthouserc.json', import.meta.url), 'utf8'),
).ci.assert;
const machine = JSON.parse(readFileSync(join(dir, 'machine.json'), 'utf8'));
// docs/ci-and-images.md, "Lighthouse on any runner": a machine measured too slow makes the check easier.
const MAX_SPEED_UP_DURING_RUNS = 1.15;
const METRICS = [
  ['largest-contentful-paint', 'LCP'],
  ['cumulative-layout-shift', 'CLS'],
  ['total-blocking-time', 'TBT'],
];

// Lighthouse CI: `lhci assert` with `aggregationMethod: "median"` takes this median.
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor((sorted.length - 1) / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle] + sorted[middle + 1]) / 2;
};
const valuesOf = (lhrs, auditId) => lhrs.map((lhr) => lhr.audits[auditId]?.numericValue);
const NO_VALUE = 'no value';
const format = (auditId, value) =>
  auditId === 'cumulative-layout-shift' ? value.toFixed(3) : `${Math.round(value)} ms`;

const runsByPath = new Map();
const errors = [];
let warned = false;
for (const file of readdirSync(dir).filter((name) => /^lhr-.*\.json$/.test(name))) {
  const lhr = JSON.parse(readFileSync(join(dir, file), 'utf8'));
  const path = new URL(lhr.requestedUrl).pathname;
  // Lighthouse CI: `lhci assert` picks a page's budget by its final URL.
  if (lhr.finalDisplayedUrl !== lhr.requestedUrl) {
    const {pathname, search} = new URL(lhr.finalDisplayedUrl);
    errors.push(`${path} landed on ${pathname}${search}`);
  }
  const slowdown = lhr.configSettings.throttling.cpuSlowdownMultiplier;
  if (slowdown !== machine.cpuSlowdownMultiplier)
    errors.push(`${path} ran with a CPU slowdown of ${slowdown}`);
  if (lhr.runtimeError) errors.push(`${path}: ${lhr.runtimeError.code}`);
  runsByPath.set(path, [...(runsByPath.get(path) ?? []), lhr]);
}

const indexDuringRuns = median(
  [...runsByPath.values()].flat().map((lhr) => lhr.environment.benchmarkIndex),
);
if (indexDuringRuns > machine.benchmarkIndex * MAX_SPEED_UP_DURING_RUNS)
  errors.push(
    `The machine was measured at a benchmark index of ${machine.benchmarkIndex} but ran at ${indexDuringRuns}, so the CPU slowdown was too small. Run the job again.`,
  );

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
    const values = valuesOf(lhrs, auditId).filter((value) => value !== undefined);
    if (!values.length) return NO_VALUE;
    const value = median(values);
    const [level, {maxNumericValue: budget}] = assertions[auditId];
    if (value <= budget) return `${format(auditId, value)} ✅ / ${format(auditId, budget)}`;
    if (level === 'warn') warned = true;
    return `${format(auditId, value)} ${level === 'warn' ? '⚠️' : '❌'} / ${format(auditId, budget)}`;
  });
  return `| ${path} | ${lhrs.length} | ${cells.join(' | ')} |`;
});
const summary = [
  '### Lighthouse: median against budget',
  '',
  `| Page | Runs | ${METRICS.map(([, name]) => name).join(' | ')} |`,
  `| --- | --- | ${METRICS.map(() => '---').join(' | ')} |`,
  ...rows,
  '',
  '| Machine | Benchmark index | During the runs | CPU slowdown |',
  '| --- | --- | --- | --- |',
  `| This runner | ${machine.benchmarkIndex} | ${indexDuringRuns} | ${machine.cpuSlowdownMultiplier}x |`,
  ...(warned
    ? [
        '',
        '⚠️ Over a budget that only warns: blocking time varies too much between CI runners to fail on.',
      ]
    : []),
  ...errors.map((error) => `\n**Failed:** ${error}`),
];

const runValues = [...runsByPath].map(
  ([path, lhrs]) =>
    `${path}: ${METRICS.map(
      ([auditId, name]) =>
        `${name} ${valuesOf(lhrs, auditId)
          .map((value) => (value === undefined ? NO_VALUE : format(auditId, value)))
          .join(', ')}`,
    ).join('; ')}`,
);

for (const error of errors) console.log(`::error title=Lighthouse::${error}`);
if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary.join('\n')}\n`);
console.log([...summary, '', '### Each run', '', ...runValues].join('\n'));
if (errors.length) process.exitCode = 1;
