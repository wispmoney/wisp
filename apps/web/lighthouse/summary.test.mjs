import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const SUMMARY = fileURLToPath(new URL('./summary.mjs', import.meta.url));

function summarize({measured, duringRuns}) {
  const dir = mkdtempSync(join(tmpdir(), 'lighthouse-summary-'));
  const url = 'http://localhost:5173/login';
  try {
    writeFileSync(
      join(dir, 'machine.json'),
      JSON.stringify({benchmarkIndex: measured, cpuSlowdownMultiplier: 3}),
    );
    duringRuns.forEach((benchmarkIndex, run) =>
      writeFileSync(
        join(dir, `lhr-${run}.json`),
        JSON.stringify({
          requestedUrl: url,
          finalDisplayedUrl: url,
          environment: {benchmarkIndex},
          configSettings: {throttling: {cpuSlowdownMultiplier: 3}},
          audits: {},
        }),
      ),
    );
    const {status, stdout} = spawnSync(process.execPath, [SUMMARY, dir], {
      encoding: 'utf8',
      env: {...process.env, GITHUB_STEP_SUMMARY: ''},
    });
    return {status, stdout};
  } finally {
    rmSync(dir, {recursive: true});
  }
}

test('a machine that was clearly faster during the runs than when measured fails the job', () => {
  const {status, stdout} = summarize({measured: 3000, duringRuns: [3000, 3451, 3500]});
  assert.equal(status, 1);
  assert.match(stdout, /::error title=Lighthouse::.*3000.*3451.*Run the job again/);
});

test('a machine that kept its speed or slowed down during the runs is only printed', () => {
  for (const index of [3000, 3440, 1500]) {
    const {status, stdout} = summarize({measured: 3000, duringRuns: [index]});
    assert.equal(status, 0, stdout);
    assert.match(stdout, new RegExp(`\\| This runner \\| 3000 \\| ${index} \\| 3x \\|`));
  }
});
