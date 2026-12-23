import {getRepositoryToken} from '@nestjs/typeorm';
import {
	type BankImportLayoutErrorCode,
	type BankImportLayoutProposal,
	bankImportLayoutErrorMessage,
} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';
import {Repository} from 'typeorm';

import {BankImportLayoutProposal as StoredProposal} from '@modules/file-import/saved-layouts/bank-import-layout-proposal.entity';
import {BankImportLayout} from '@modules/file-import/saved-layouts/bank-import-layout.entity';
import {LayoutMapper} from '@modules/file-import/saved-layouts/mapper/layout-mapper';
import {LayoutAnswer} from '@modules/file-import/saved-layouts/mapper/layout-mapper.contract';

import {getApp} from '../setup/e2e.setup';
import {sendFiles} from './import-utils';
import {ORIGIN} from './origin';

export const mapLayout = jest.spyOn(LayoutMapper.prototype, 'mapLayout');
beforeEach(() => mapLayout.mockReset());

export const layoutTables = () => ({
	proposals: getApp().get<Repository<StoredProposal>>(getRepositoryToken(StoredProposal)),
	layouts: getApp().get<Repository<BankImportLayout>>(getRepositoryToken(BankImportLayout)),
});

export const layoutRefusal = (
	statusCode: number,
	code: BankImportLayoutErrorCode,
	details: {column?: number; bank?: string} = {},
) => ({
	statusCode,
	code,
	message: bankImportLayoutErrorMessage({code, ...details}),
	...details,
});

export function propose(agent: TestAgent, file: Buffer, {bankId}: {bankId?: string} = {}) {
	return sendFiles(agent, '/bank-imports/layout-proposals', [file], bankId === undefined ? {} : {bankId});
}

export function confirm(agent: TestAgent, proposalId: string, body: Record<string, unknown>) {
	return agent.post(`/bank-imports/layout-proposals/${proposalId}/confirm`).set('Origin', ORIGIN).send(body);
}

export function correct(agent: TestAgent, proposalId: string, file: Buffer, mapping: object | string) {
	return agent
		.post(`/bank-imports/layout-proposals/${proposalId}/correct`)
		.set('Origin', ORIGIN)
		.field('mapping', typeof mapping === 'string' ? mapping : JSON.stringify(mapping))
		.attach('files', file, 'upload-0.bin');
}

export const CARD_MAPPING = {
	columns: [
		{field: 'date', column: 1},
		{field: 'counterparty', column: 2},
		{field: 'description', column: 3},
		{field: 'amount', column: 4},
	],
	amount: 'positiveOut',
	direction: null,
	balance: null,
	accountLine: null,
	dateFormat: 'DD/MM/YYYY',
};

export async function saveLayout(
	agent: TestAgent,
	file: Buffer,
	answer: LayoutAnswer,
	body: Record<string, unknown>,
): Promise<{id: string}> {
	mapLayout.mockResolvedValueOnce(answer);
	const proposal = (await propose(agent, file).expect(201)).body as BankImportLayoutProposal;
	return (await confirm(agent, proposal.id, body).expect(201)).body as {id: string};
}
