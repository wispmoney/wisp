import {mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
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
    const picture = Buffer.from(await response.arrayBuffer());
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
  const unknown = removed.filter((one) => !banks.some(({name}) => isLogoRemoved(name, [one])));
  if (unknown.length > 0)
    throw new Error(
      `No bank in the answer is called ${unknown.join(', ')}. Write the names in removed-logos.json as the provider does, or its logo comes back.`,
    );
  const list: Record<string, string[]> = {};
  for (const {name, country} of banks) (list[country] ??= []).push(name);
  for (const names of Object.values(list)) names.sort((a, b) => a.localeCompare(b, 'en'));

  const read: {file: string; picture: Buffer; isRemoved: boolean}[] = [];
  const withoutLogo: string[] = [];
  for (const {name, country, logo} of banks) {
    if (!logo) continue;
    const answered = await readLogo(logo);
    if (answered)
      read.push({
        file: `${logoFile(country, name)}.${answered.extension}`,
        picture: answered.picture,
        isRemoved: isLogoRemoved(name, removed),
      });
    else withoutLogo.push(`${country} ${name}`);
  }
  const removedPictures = read.filter(({isRemoved}) => isRemoved);
  const logos = read.filter(
    ({picture}) => !removedPictures.some((gone) => gone.picture.equals(picture)),
  );

  const next = `${folder}/next`;
  rmSync(next, {recursive: true, force: true});
  mkdirSync(`${next}/logos`, {recursive: true});
  for (const {file, picture} of logos) {
    mkdirSync(path.dirname(`${next}/logos/${file}`), {recursive: true});
    writeFileSync(`${next}/logos/${file}`, picture);
  }
  const sorted = Object.fromEntries(Object.entries(list).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(`${next}/sync-list.json`, `${JSON.stringify(sorted, null, 2)}\n`);
  rmSync(`${folder}/logos`, {recursive: true, force: true});
  renameSync(`${next}/logos`, `${folder}/logos`);
  renameSync(`${next}/sync-list.json`, `${folder}/sync-list.json`);
  rmSync(next, {recursive: true});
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
