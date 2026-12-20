import {lstatSync, readlinkSync, rmSync, symlinkSync} from 'node:fs';
import {dirname, relative, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const apiDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const contractsDir = resolve(apiDir, '../../packages/contracts');
const link = resolve(contractsDir, 'node_modules');
const target = relative(contractsDir, resolve(apiDir, 'node_modules'));

const current = (() => {
	try {
		return lstatSync(link);
	} catch {
		return undefined;
	}
})();
if (current && !current.isSymbolicLink()) {
	console.error(`${link} is a folder; remove it so contracts load their peers from the API.`);
	process.exit(1);
}
if (!current || readlinkSync(link) !== target) {
	rmSync(link, {force: true});
	symlinkSync(target, link);
}
