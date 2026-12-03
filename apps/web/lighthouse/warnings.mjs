// Turns Lighthouse CI's budget results into GitHub warning annotations and a job summary. It never fails the job:
// the budgets only warn.
import {appendFileSync, readFileSync} from 'node:fs';

const [resultsPath = '.lighthouseci/assertion-results.json'] = process.argv.slice(2);
const results = JSON.parse(readFileSync(resultsPath, 'utf8'));
const missed = results.filter(({passed}) => !passed);

const format = (auditId, value) =>
  auditId === 'cumulative-layout-shift' ? value.toFixed(3) : `${Math.round(value)} ms`;
const lines = missed.map(
  ({url, auditId, actual, expected}) =>
    `${new URL(url).pathname}: ${auditId} ${format(auditId, actual)}, budget ${format(auditId, expected)}`,
);

for (const line of lines) console.log(`::warning title=Lighthouse budget::${line}`);
const summary = lines.length
  ? ['### Lighthouse: over budget (median of 5 runs)', '', ...lines.map((line) => `- ${line}`)]
  : ['### Lighthouse: every page within budget (median of 5 runs)'];
if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary.join('\n')}\n`);
else console.log(summary.join('\n'));
