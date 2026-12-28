import tsParser from '@typescript-eslint/parser';
import {Linter} from 'eslint';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';

import config from '../../eslint.config.js';

const linter = new Linter();
const TYPESCRIPT: Linter.Config = {
  files: ['**/*.{ts,tsx}'],
  languageOptions: {parser: tsParser, parserOptions: {ecmaFeatures: {jsx: true}}},
};

export function reportsOf(
  rule: string,
  code: string,
  filename: string,
  parser: Linter.Config = TYPESCRIPT,
): number {
  const entriesOfRule = config.flatMap(({rules, ...entry}) => {
    const setting = rules?.[rule];
    return setting === undefined ? [] : {...entry, rules: {[rule]: setting}};
  });
  const messages = linter.verify(code, [...entriesOfRule, parser], {filename});
  const broken = messages.find(({fatal}) => fatal);
  if (broken) throw new Error(`${filename}: ${broken.message}`);
  return messages.filter(({ruleId}) => ruleId === rule).length;
}

const APP = fileURLToPath(new URL('../..', import.meta.url));

export function typedReports(rule: string, codes: string[]) {
  const files = new Map(codes.map((code, index) => [`${APP}src/utils/example-${index}.ts`, code]));
  const {config: appConfig} = ts.readConfigFile(`${APP}tsconfig.app.json`, ts.sys.readFile) as {
    config: object;
  };
  const {options} = ts.parseJsonConfigFileContent(
    {...appConfig, include: [], files: []},
    ts.sys,
    APP,
  );
  const host = ts.createCompilerHost(options, true);
  const {fileExists, readFile} = host;
  host.fileExists = (path) => files.has(path) || fileExists(path);
  host.readFile = (path) => files.get(path) ?? readFile(path);
  const program = ts.createProgram([...files.keys()], options, host);
  const parser: Linter.Config = {
    files: ['**/*.ts'],
    languageOptions: {parser: tsParser, parserOptions: {programs: [program]}},
  };
  const pathOf = new Map([...files].map(([path, code]) => [code, path]));
  return (code: string) => reportsOf(rule, code, pathOf.get(code)!, parser);
}
