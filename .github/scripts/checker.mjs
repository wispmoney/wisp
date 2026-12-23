import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import path from 'node:path';

// GitHub Actions: workflow commands escape `%`, CR and LF in data, and also `:` and `,` in properties.
const escapeData = (value) =>
  String(value).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
const escapeProperty = (value) => escapeData(value).replaceAll(':', '%3A').replaceAll(',', '%2C');

export function runChecker({name, passed, check}) {
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], {encoding: 'utf8'}).trim();
  const tracked = execFileSync('git', ['ls-files', '-z'], {cwd: root, encoding: 'utf8'})
    .split('\0')
    .filter(Boolean);
  const problems = check({
    root,
    tracked,
    read: (file) => readFileSync(path.join(root, file), 'utf8'),
  });
  const annotate = process.env.GITHUB_ACTIONS === 'true';
  for (const {file, line, message} of problems) {
    console.error(
      annotate
        ? `::error file=${escapeProperty(file)},line=${line}::${escapeData(message)}`
        : `${file}:${line}: ${message}`,
    );
  }
  if (problems.length > 0) {
    console.error(`${name}: ${problems.length} problem(s)`);
    process.exitCode = 1;
  } else {
    console.log(`${name}: ${passed}`);
  }
}
