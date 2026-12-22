import TestAgent from 'supertest/lib/agent';

import {ORIGIN} from './origin';

export function importFile(agent: TestAgent, file: Buffer) {
	return importFiles(agent, [file]).expect(201);
}

export function importFiles(agent: TestAgent, files: readonly Buffer[], {bankId}: {bankId?: string} = {}) {
	return sendFiles(agent, '/bank-imports', files, bankId === undefined ? {} : {bankId});
}

export function sendFiles(
	agent: TestAgent,
	path: string,
	files: readonly Buffer[],
	fields: Record<string, string> = {},
) {
	const upload = agent.post(path).set('Origin', ORIGIN);
	for (const [name, value] of Object.entries(fields)) upload.field(name, value);
	for (const [index, file] of files.entries()) upload.attach('files', file, `upload-${index}.bin`);
	return upload;
}
