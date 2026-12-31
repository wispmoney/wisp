import {execFileSync} from 'node:child_process';
import {readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';

const [rounds, out] = process.argv.slice(2);
const web = new URL('../../', import.meta.url).pathname;
const VARIANTS = {normal: 'off', again: 'off', compiler: 'on'};
const names = Object.keys(VARIANTS);
const samples = [];
for (let round = 0; round < Number(rounds); round++)
  for (const variant of names.map((_, index) => names[(index + round) % names.length])) {
    rmSync(`${web}node_modules/.vite`, {recursive: true, force: true});
    const started = performance.now();
    execFileSync('npx', ['vite', 'build', '--outDir', `dist-${variant}`, '--emptyOutDir'], {
      cwd: web,
      env: {...process.env, REACT_COMPILER: VARIANTS[variant]},
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    const took = performance.now() - started;
    const files = readdirSync(`${web}dist-${variant}/assets`).filter((name) =>
      name.endsWith('.js'),
    );
    const code = files.map((name) => readFileSync(`${web}dist-${variant}/assets/${name}`));
    samples.push({
      round,
      variant,
      results: {
        Build: {'app build': took},
        'All JavaScript': {
          unpacked: code.reduce((sum, file) => sum + file.length, 0),
          compressed: code.reduce((sum, file) => sum + gzipSync(file, {level: 9}).length, 0),
          'compiled files': code.filter((file) => file.includes('memo_cache_sentinel')).length,
        },
      },
    });
    writeFileSync(out, JSON.stringify({samples}));
  }
