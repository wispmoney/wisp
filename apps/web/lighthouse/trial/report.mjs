import {readFileSync} from 'node:fs';

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
let seed = 1;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
function difference(pairs) {
  const gaps = pairs.map(([from, to]) => to - from);
  const draws = Array.from({length: 4000}, () =>
    median(gaps.map(() => gaps[Math.floor(random() * gaps.length)])),
  ).sort((a, b) => a - b);
  return {middle: median(gaps), low: draws[100], high: draws[3899]};
}

const table = new Map();
let failed = 0;
for (const file of process.argv.slice(2)) {
  const {samples} = JSON.parse(readFileSync(file, 'utf8'));
  failed += samples.filter(({error}) => error).length;
  const of = (round, variant) =>
    samples.find((sample) => sample.round === round && sample.variant === variant)?.results;
  for (const round of new Set(samples.map((sample) => sample.round))) {
    const [normal, again, compiler] = ['normal', 'again', 'compiler'].map((name) =>
      of(round, name),
    );
    if (!normal || !again || !compiler) continue;
    for (const [area, measures] of Object.entries(normal))
      for (const [measure, value] of Object.entries(measures)) {
        const key = `${area} | ${measure}`;
        const row = table.get(key) ?? {noise: [], change: []};
        row.noise.push([value, again[area][measure]]);
        row.change.push([value, compiler[area][measure]]);
        table.set(key, row);
      }
  }
}

const show = (value) => Math.round(value).toLocaleString('en');
const span = ({middle, low, high}) => `${show(middle)} (${show(low)} to ${show(high)})`;
console.log(`Runs that failed: ${failed}\n`);
console.log(
  '| What | Measure | Pairs | Normal | Compiler | Normal vs itself | Compiler vs normal | Change | Clear of noise |',
);
console.log('| -- | -- | -- | -- | -- | -- | -- | -- | -- |');
for (const [key, {noise, change}] of table) {
  const [self, effect] = [difference(noise), difference(change)];
  const normal = median(change.map(([from]) => from));
  const outside = effect.low > 0 || effect.high < 0;
  const beyond = Math.abs(effect.middle) > Math.max(Math.abs(self.low), Math.abs(self.high));
  const share = normal ? `${((100 * effect.middle) / normal).toFixed(1)}%` : '';
  console.log(
    `| ${key} | ${change.length} | ${show(normal)} | ${show(median(change.map(([, to]) => to)))} | ${span(self)} | ${span(effect)} | ${share} | ${outside && beyond ? 'yes' : 'no'} |`,
  );
}
