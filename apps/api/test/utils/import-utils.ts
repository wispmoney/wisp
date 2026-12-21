import TestAgent from 'supertest/lib/agent';

import {ORIGIN} from './origin';

export function importFile(agent: TestAgent, file: Buffer) {
	return agent.post('/bank-imports').set('Origin', ORIGIN).attach('files', file, 'upload-0.bin').expect(201);
}
