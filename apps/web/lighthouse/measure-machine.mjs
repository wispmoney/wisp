import {pageFunctions} from 'lighthouse/core/lib/page-functions.js';
import {mkdirSync, writeFileSync} from 'node:fs';
import puppeteer from 'puppeteer-core';

import {cpuSlowdownFor} from './cpu-slowdown.mjs';

const SAMPLES = 9;
const {CHROME_PATH} = process.env;

const browser = await puppeteer.launch(
  CHROME_PATH ? {executablePath: CHROME_PATH} : {channel: 'chrome'},
);
const samples = [];
try {
  const page = await browser.newPage();
  while (samples.length < SAMPLES)
    samples.push(await page.evaluate(pageFunctions.computeBenchmarkIndex));
} finally {
  await browser.close();
}

const benchmarkIndex = samples.toSorted((a, b) => a - b)[(SAMPLES - 1) / 2];
console.log(`Benchmark index ${benchmarkIndex}, the median of ${samples.join(', ')}`);
try {
  const cpuSlowdownMultiplier = cpuSlowdownFor(benchmarkIndex);
  mkdirSync('.lighthouseci', {recursive: true});
  writeFileSync(
    '.lighthouseci/machine.json',
    JSON.stringify({benchmarkIndex, cpuSlowdownMultiplier}),
  );
  console.log(`CPU slowdown ${cpuSlowdownMultiplier}`);
} catch (error) {
  console.log(`::error title=Lighthouse::${error.message}`);
  process.exitCode = 1;
}
