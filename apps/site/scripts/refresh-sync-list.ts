import {mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {z} from 'zod';

import {isLeftOut} from '../src/banks/bank-names.ts';
import {isLogoRemoved, logoFile} from '../src/banks/logo-files.ts';

const INSTITUTIONS = 'https://api.synci.io/api/v1/finance/institutions';
const FOLDER = path.resolve(import.meta.dirname, '../src/banks');
const LARGEST_LOGO = 200_000;
const EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/svg+xml': 'svg',
  'image/webp': 'webp',
};

const answerSchema = z.array(
  z.object({
    name: z.string().trim().min(1),
    country: z.string().regex(/^[A-Z]{2}$/),
    logo: z.url().nullish(),
  }),
);

type Refresh = {answer: unknown; folder: string; removed: readonly string[]};

async function readLogo(address: string) {
  try {
    const response = await fetch(address);
    const type = response.headers.get('content-type')?.split(';')[0] ?? '';
    const extension = EXTENSIONS[type];
    if (!response.ok || !extension) return undefined;
    const picture = new Uint8Array(await response.arrayBuffer());
    return picture.length > LARGEST_LOGO ? undefined : {picture, extension};
  } catch {
    return undefined;
  }
}

export async function refreshSyncList({answer, folder, removed}: Refresh): Promise<string[]> {
  const parsed = answerSchema.safeParse(answer);
  if (!parsed.success)
    throw new Error(`The answer is not a list of banks: ${z.prettifyError(parsed.error)}`);
  const banks = parsed.data.filter(({country}) => !isLeftOut(country));
  const list: Record<string, string[]> = {};
  for (const {name, country} of banks) (list[country] ??= []).push(name);
  for (const names of Object.values(list)) names.sort((a, b) => a.localeCompare(b, 'en'));

  const logos = new Map<string, Uint8Array>();
  const withoutLogo: string[] = [];
  for (const {name, country, logo} of banks) {
    if (!logo || isLogoRemoved(name, removed)) continue;
    const read = await readLogo(logo);
    if (!read) {
      withoutLogo.push(`${country} ${name}`);
      continue;
    }
    logos.set(`${folder}/logos/${logoFile(country, name)}.${read.extension}`, read.picture);
  }

  rmSync(`${folder}/logos`, {recursive: true, force: true});
  mkdirSync(folder, {recursive: true});
  for (const [file, picture] of logos) {
    mkdirSync(path.dirname(file), {recursive: true});
    writeFileSync(file, picture);
  }
  const sorted = Object.fromEntries(Object.entries(list).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(`${folder}/sync-list.json`, `${JSON.stringify(sorted, null, 2)}\n`);
  return withoutLogo;
}

if (import.meta.main) {
  const token = process.env.SYNCI_TOKEN;
  if (!token) throw new Error('Set SYNCI_TOKEN in an env file and pass it with --env-file.');
  const response = await fetch(INSTITUTIONS, {headers: {authorization: `Bearer ${token}`}});
  if (!response.ok) throw new Error(`Synci answered ${response.status}.`);
  const removed = JSON.parse(readFileSync(`${FOLDER}/removed-logos.json`, 'utf8')) as string[];
  const withoutLogo = await refreshSyncList({
    answer: await response.json(),
    folder: FOLDER,
    removed,
  });
  console.log(`Saved the list. Logos that couldn't be read: ${withoutLogo.join(', ') || 'none'}.`);
}
