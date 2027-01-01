import {createHash} from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import {z} from 'zod';

import {isLeftOut} from '../src/banks/bank-names.ts';
import {isLogoRemoved, logoFile} from '../src/banks/logo-files.ts';

const INSTITUTIONS = 'https://api.synci.io/api/v1/finance/institutions';
const ONLY_BANKS = {'filter[domain]': 'bank', 'filter[integrator]': 'GOCARDLESS'};
const MOST_PER_PAGE = '100';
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

const pageSchema = z.object({
  data: z.array(z.unknown()),
  meta: z.object({current_page: z.int(), last_page: z.int().min(1), total: z.int().min(1)}),
});

export async function readInstitutions(address: string, token: string): Promise<unknown[]> {
  const all: unknown[] = [];
  let total = 0;
  for (let page = 1, last = 1; page <= last; page++) {
    const query = new URLSearchParams({
      ...ONLY_BANKS,
      'page[size]': MOST_PER_PAGE,
      'page[number]': String(page),
    });
    const response = await fetch(`${address}?${query}`, {
      headers: {accept: 'application/json', authorization: `Bearer ${token}`},
    });
    if (!response.ok) throw new Error(`Synci answered ${response.status} for page ${page}.`);
    const parsed = pageSchema.safeParse(await response.json());
    if (!parsed.success)
      throw new Error(`Page ${page} has another shape: ${z.prettifyError(parsed.error)}`);
    const {data, meta} = parsed.data;
    if (meta.current_page !== page)
      throw new Error(`Asked Synci for page ${page} and got page ${meta.current_page}.`);
    all.push(...data);
    last = meta.last_page;
    total = meta.total;
  }
  if (all.length !== total)
    throw new Error(`Synci has ${total} banks and its pages held ${all.length}.`);
  return all;
}

type Refresh = {answer: unknown; folder: string; removed: readonly string[]};

async function readLogo(address: string) {
  try {
    const response = await fetch(address);
    const type = response.headers.get('content-type')?.split(';')[0] ?? '';
    const extension = EXTENSIONS[type];
    if (!response.ok || !extension) return undefined;
    const picture = Buffer.from(await response.arrayBuffer());
    const isPicture = picture.length > 0 && picture.length <= LARGEST_LOGO;
    return isPicture ? {picture, extension} : undefined;
  } catch {
    return undefined;
  }
}

type Place = {country: string; name: string};
type Logo = {file: string; picture: Buffer};

const placeName = ({country, name}: Place) => `${country} ${name}`;
const placed = (banks: readonly Place[]) => banks.map(placeName).join(', ');

function folderName(logos: readonly Logo[]) {
  const hash = createHash('sha256');
  for (const {file, picture} of logos) hash.update(`${file} ${picture.length} `).update(picture);
  return hash.digest('hex').slice(0, 12);
}

function save(folder: string, list: Record<string, string[]>, logos: readonly Logo[]) {
  const listFile = `${folder}/sync-list.json`;
  const used = existsSync(listFile)
    ? (JSON.parse(readFileSync(listFile, 'utf8')) as {logos: string | null}).logos
    : null;
  const own = logos.length > 0 ? folderName(logos) : null;
  if (own && own !== used) {
    const ownFolder = `${folder}/logos/${own}`;
    rmSync(ownFolder, {recursive: true, force: true});
    mkdirSync(ownFolder, {recursive: true});
    for (const {file, picture} of logos) {
      mkdirSync(path.dirname(`${ownFolder}/${file}`), {recursive: true});
      writeFileSync(`${ownFolder}/${file}`, picture);
    }
  }
  const banks = Object.fromEntries(Object.entries(list).sort(([a], [b]) => a.localeCompare(b)));
  mkdirSync(folder, {recursive: true});
  const next = `${folder}/sync-list.next.json`;
  writeFileSync(next, `${JSON.stringify({logos: own, banks}, null, 2)}\n`);
  renameSync(next, listFile);
  const kept = existsSync(`${folder}/logos`) ? readdirSync(`${folder}/logos`) : [];
  for (const other of kept)
    if (other !== own) rmSync(`${folder}/logos/${other}`, {recursive: true});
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

  const read: (Logo & {isRemoved: boolean})[] = [];
  const withoutLogo: Place[] = [];
  for (const {name, country, logo} of banks) {
    const isRemoved = isLogoRemoved(name, removed);
    if (!logo && !isRemoved) continue;
    const answered = logo ? await readLogo(logo) : undefined;
    if (answered)
      read.push({
        file: `${logoFile(country, name)}.${answered.extension}`,
        picture: answered.picture,
        isRemoved,
      });
    else withoutLogo.push({country, name});
  }
  const unread = withoutLogo.filter(({name}) => isLogoRemoved(name, removed));
  if (unread.length > 0)
    throw new Error(
      `Couldn't read the logo of ${placed(unread)}. It was removed, and a copy under another name can't be found without it. Nothing was changed. Run this again. If the provider has no logo for it any more, look for copies yourself and put their names in removed-logos.json in its place.`,
    );
  const removedPictures = read.filter(({isRemoved}) => isRemoved);
  const logos = read.filter(
    ({picture}) => !removedPictures.some((gone) => gone.picture.equals(picture)),
  );

  save(folder, list, logos);
  return withoutLogo.map(placeName);
}

if (import.meta.main) {
  const token = process.env.SYNCI_TOKEN;
  if (!token) throw new Error('Set SYNCI_TOKEN in an env file and pass it with --env-file.');
  const removed = JSON.parse(readFileSync(`${FOLDER}/removed-logos.json`, 'utf8')) as string[];
  const withoutLogo = await refreshSyncList({
    answer: await readInstitutions(INSTITUTIONS, token),
    folder: FOLDER,
    removed,
  });
  console.log(`Saved the list. Logos that couldn't be read: ${withoutLogo.join(', ') || 'none'}.`);
}
