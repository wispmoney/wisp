import {readFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const apiDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (path) => JSON.parse(readFileSync(resolve(apiDir, path), 'utf8'));

const stale = Object.entries(readJson('package-lock.json').packages).filter(([path, entry]) => {
	if (!path || entry.link) return false;
	try {
		return readJson(`${path}/package.json`).version !== entry.version;
	} catch {
		return !entry.optional;
	}
});
if (stale.length > 0) {
	const names = stale.map(([path]) => path.replace(/^.*node_modules\//, ''));
	const listed = names.slice(0, 10).join(', ') + (names.length > 10 ? ` and ${names.length - 10} more` : '');
	console.error(`Installed packages differ from package-lock.json (${listed}). Run npm ci in apps/api.`);
	process.exit(1);
}
