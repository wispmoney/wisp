import lighthouse from 'lighthouse';
import {execFileSync} from 'node:child_process';
import {readFileSync, writeFileSync} from 'node:fs';
import puppeteer from 'puppeteer-core';

import signIn from '../sign-in.cjs';

const [rounds, out, ...pairs] = process.argv.slice(2);
const variants = pairs.map((pair) => pair.split('='));
const {NETWORK, CHROME_PATH} = process.env;
const {cpuSlowdownMultiplier, benchmarkIndex} = JSON.parse(
  readFileSync('.lighthouseci/machine.json', 'utf8'),
);
const ORIGIN = 'http://localhost:5173';
const PAGES = {
  Home: '/',
  Transactions: '/transactions',
  Trends: '/trends?interval=year&period=2026-01-01',
};
const AUDITS = {
  'main content shown': 'largest-contentful-paint',
  'blocked while opening': 'total-blocking-time',
  'running JavaScript': 'bootup-time',
  'all page work': 'mainthread-work-breakdown',
};
const ROWS = 600;
const WORDS = ['example', 'market', 'housing', 'kiosk'];
const docker = (...args) => execFileSync('docker', args, {encoding: 'utf8'});
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function serve(image) {
  try {
    docker('rm', '--force', 'compiler-trial');
  } catch {}
  docker(
    ...['run', '--detach', '--name', 'compiler-trial', '--network', NETWORK],
    ...['--publish', '127.0.0.1:5173:8080', image],
  );
  for (let tries = 0; tries < 100; tries++) {
    if ((await fetch(`${ORIGIN}/api/health`).catch(() => null))?.status) return;
    await sleep(100);
  }
  throw new Error(`${image} did not start`);
}

async function open(browser, path) {
  const url = ORIGIN + path;
  await signIn(browser, {url});
  const {lhr} = await lighthouse(url, {
    port: Number(new URL(browser.wsEndpoint()).port),
    logLevel: 'error',
    onlyCategories: ['performance'],
    throttling: {cpuSlowdownMultiplier},
  });
  if (lhr.runtimeError) throw new Error(lhr.runtimeError.message);
  if (new URL(lhr.finalDisplayedUrl).pathname !== new URL(url).pathname)
    throw new Error(`${path} landed on ${lhr.finalDisplayedUrl}`);
  const measured = Object.entries(AUDITS).map(([name, id]) => [name, lhr.audits[id].numericValue]);
  const scripts = lhr.audits['network-requests'].details.items.filter(
    ({resourceType}) => resourceType === 'Script',
  );
  const sent = scripts.reduce((sum, {transferSize}) => sum + transferSize, 0);
  return Object.fromEntries([...measured, ['JavaScript downloaded', sent]]);
}

async function work(session, action) {
  const read = async () => {
    const {metrics} = await session.send('Performance.getMetrics');
    return Object.fromEntries(metrics.map(({name, value}) => [name, value * 1000]));
  };
  const before = await read();
  await action();
  const after = await read();
  return {
    'running JavaScript': after.ScriptDuration - before.ScriptDuration,
    'all page work': after.TaskDuration - before.TaskDuration,
  };
}

async function interact(browser) {
  await signIn(browser, {url: `${ORIGIN}/transactions`});
  const page = await browser.newPage();
  await page.setViewport({
    width: 412,
    height: 823,
    deviceScaleFactor: 1.75,
    isMobile: true,
    hasTouch: true,
  });
  await page.goto(`${ORIGIN}/transactions`);
  await page.waitForSelector('[data-transaction-row]');
  await page.waitForNetworkIdle();
  const session = await page.createCDPSession();
  await session.send('Performance.enable');
  await page.emulateCPUThrottling(cpuSlowdownMultiplier);
  const rows = () => page.$$eval('[data-transaction-row]', (all) => all.length);

  await page.evaluate(() => {
    window.trial = {frames: [], keys: []};
    let last = performance.now();
    const frame = (now) => {
      window.trial.frames.push(now - last);
      last = now;
      if (window.trial.scrolling) requestAnimationFrame(frame);
    };
    window.trial.scrolling = true;
    requestAnimationFrame(frame);
  });
  const scrollWork = await work(session, async () => {
    for (let swipes = 0; (await rows()) < ROWS; swipes++) {
      if (swipes > 60) throw new Error(`The list stopped at ${await rows()} rows`);
      await session.send('Input.synthesizeScrollGesture', {
        x: 200,
        y: 500,
        yDistance: -4000,
        speed: 4000,
        gestureSourceType: 'touch',
      });
    }
  });
  const frames = await page.evaluate(() => {
    window.trial.scrolling = false;
    return window.trial.frames;
  });
  const listed = await rows();

  const field = '[data-testid="bank-transactions-search"]';
  await page.focus(field);
  await page.evaluate((selector) => {
    const {port1, port2} = new MessageChannel();
    const waiting = [];
    port1.onmessage = () => window.trial.keys.push(performance.now() - waiting.shift());
    document.querySelector(selector).addEventListener(
      'input',
      (event) => {
        waiting.push(event.timeStamp);
        requestAnimationFrame(() => port2.postMessage(null));
      },
      {capture: true},
    );
  }, field);
  const typeWork = await work(session, async () => {
    for (const word of WORDS) {
      await page.keyboard.type(word, {delay: 90});
      await page.waitForFunction(
        (text) => new URL(location.href).searchParams.get('search')?.includes(text),
        {},
        word,
      );
      await page.waitForNetworkIdle({idleTime: 400});
      for (const _ of word) await page.keyboard.press('Backspace', {delay: 20});
      await page.waitForFunction(() => !new URL(location.href).searchParams.has('search'));
      await page.waitForNetworkIdle({idleTime: 400});
    }
  });
  const keys = (await page.evaluate(() => window.trial.keys)).sort((a, b) => a - b);
  await page.close();
  return {
    Scrolling: {
      'time lost to stuck frames': frames.reduce((sum, ms) => sum + Math.max(0, ms - 50), 0),
      'longest stuck frame': Math.max(...frames),
      ...scrollWork,
      rows: listed,
    },
    Typing: {
      'letter shown, usual': keys[Math.floor(keys.length / 2)],
      'letter shown, slowest': keys.at(-1),
      ...typeWork,
      keys: keys.length,
    },
  };
}

const samples = [];
const order = (round) => {
  const turned = variants.map((_, index) => variants[(index + round) % variants.length]);
  return Math.floor(round / variants.length) % 2 ? turned.reverse() : turned;
};
for (let round = 0; round < Number(rounds); round++)
  for (const [variant, image] of order(round)) {
    const started = Date.now();
    await serve(image);
    const browser = await puppeteer.launch(
      CHROME_PATH ? {executablePath: CHROME_PATH} : {channel: 'chrome'},
    );
    try {
      const results = {};
      for (const [name, path] of Object.entries(PAGES)) results[name] = await open(browser, path);
      Object.assign(results, await interact(browser));
      samples.push({round, variant, results});
    } catch (error) {
      samples.push({round, variant, error: error.message});
      console.log(`::warning::round ${round} ${variant}: ${error.message}`);
    } finally {
      await browser.close();
    }
    writeFileSync(out, JSON.stringify({benchmarkIndex, cpuSlowdownMultiplier, samples}));
    console.log(`round ${round} ${variant} ${Math.round((Date.now() - started) / 1000)} s`);
  }
docker('rm', '--force', 'compiler-trial');
