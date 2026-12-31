import {readFileSync, writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

interface Suite {
  title: string;
  specs?: {tests: {results: {duration: number}[]}[]}[];
  suites?: Suite[];
}
interface Report {
  suites: Suite[];
}

const secondsOf = (suite: Suite): number =>
  [
    ...(suite.specs ?? []).flatMap((spec) =>
      spec.tests.flatMap((run) => run.results.slice(-1).map(({duration}) => duration / 1000)),
    ),
    ...(suite.suites ?? []).map(secondsOf),
  ].reduce((sum, seconds) => sum + seconds, 0);

export function specTimes(reports: Report[]) {
  const runs = new Map<string, number[]>();
  for (const {suites} of reports) {
    // Playwright: a JSON report's top-level suites are files, titled with their paths.
    for (const suite of suites.filter(({title}) => !title.startsWith('catalogue/'))) {
      const spec = `test/${suite.title}`;
      runs.set(spec, [...(runs.get(spec) ?? []), secondsOf(suite)]);
    }
  }
  return Object.fromEntries(
    [...runs]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([spec, seconds]) => [
        spec,
        Math.round(seconds.reduce((sum, value) => sum + value, 0) / seconds.length),
      ]),
  );
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const reports = process.argv
    .slice(2)
    .map((file) => JSON.parse(readFileSync(file, 'utf8')) as Report);
  writeFileSync(
    `${import.meta.dirname}/../test/spec-times.json`,
    `${JSON.stringify(specTimes(reports), null, 2)}\n`,
  );
}
