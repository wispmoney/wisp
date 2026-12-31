import {globSync, readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const byText = (a: string, b: string) => (a < b ? -1 : 1);

export function shardSpecs(
  specs: string[],
  secondsBySpec: Record<string, number | undefined>,
  total: number,
) {
  const measured = specs
    .map((spec) => secondsBySpec[spec])
    .filter((seconds) => seconds !== undefined);
  const typical = measured.reduce((sum, seconds) => sum + seconds, 0) / (measured.length || 1);
  const secondsOf = (spec: string) => secondsBySpec[spec] ?? typical;
  const shards = Array.from({length: total}, () => ({seconds: 0, specs: [] as string[]}));

  for (const spec of [...specs].sort((a, b) => secondsOf(b) - secondsOf(a) || byText(a, b))) {
    const quickest = shards.reduce((best, shard) => (shard.seconds < best.seconds ? shard : best));
    quickest.seconds += secondsOf(spec);
    quickest.specs.push(spec);
  }
  return shards.map((shard) => shard.specs.sort(byText));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [share, ...leftOut] = process.argv.slice(2);
  const [shard, total] = share.split('/').map(Number);
  const root = `${import.meta.dirname}/..`;
  const times = JSON.parse(readFileSync(`${root}/test/spec-times.json`, 'utf8')) as Record<
    string,
    number
  >;
  const specs = globSync('test/**/*.spec.ts', {
    cwd: root,
    exclude: ['test/unit', ...leftOut].map((folder) => `${folder}/**`),
  });
  console.log(shardSpecs(specs, times, total)[shard - 1].join('\n'));
}
