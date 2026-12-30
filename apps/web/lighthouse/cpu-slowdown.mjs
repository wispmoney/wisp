// docs/ci-and-images.md, "Lighthouse on any runner": the reference is the runner the LCP limits were last set on.
const REFERENCE = {benchmarkIndex: 3940, cpuSlowdownMultiplier: 4};
const PLAUSIBLE_MULTIPLIER = {min: 2, max: 6};

export function cpuSlowdownFor(benchmarkIndex) {
  const multiplier = (REFERENCE.cpuSlowdownMultiplier * benchmarkIndex) / REFERENCE.benchmarkIndex;
  const {min, max} = PLAUSIBLE_MULTIPLIER;
  if (!(multiplier >= min && multiplier <= max))
    throw new RangeError(
      `A benchmark index of ${benchmarkIndex} needs a CPU slowdown of ${multiplier.toFixed(2)}, outside ${min} to ${max}`,
    );
  return Number(multiplier.toFixed(2));
}
