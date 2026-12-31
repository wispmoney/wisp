import {Injectable} from '@nestjs/common';
import {createHash} from 'node:crypto';
import type {EntityManager} from 'typeorm';

import {WispError} from '@core/errors/wisp.error';
import {Clock} from '@core/time/clock';
import type {Account} from '@modules/account/account.entity';

import {transactionError} from '../errors/banking.error';
import {
	type CorrectionSave,
	type SavedCorrection,
	canBeUndone,
	followUpsLeft,
	undoReference,
} from './correction-records';
import {CorrectionUndo} from './correction-undo.entity';

export function correctionSave<Request extends {saveId?: string}>(
	correction: string,
	{saveId, ...request}: Request,
): CorrectionSave | undefined {
	if (!saveId) return undefined;
	return {
		id: saveId,
		hash: createHash('sha256')
			.update(JSON.stringify([correction, request]))
			.digest('hex'),
	};
}

@Injectable()
export class CorrectionSaveService {
	constructor(private readonly clock: Clock) {}

	async findSaved(
		manager: EntityManager,
		ownerId: Account['id'],
		save: CorrectionSave | undefined,
	): Promise<SavedCorrection | null> {
		if (!save) return null;
		const recorded = await manager.getRepository(CorrectionUndo).findOneBy({accountId: ownerId, saveId: save.id});
		if (!recorded) return null;
		if (recorded.saveHash !== save.hash) throw transactionError(409, 'save_id_reused');
		return {
			updated: recorded.changed,
			...followUpsLeft(recorded.leftAsIs),
			...(canBeUndone(recorded, this.clock.now()) && undoReference(recorded)),
		};
	}

	async chooseUnlessSaved<Chosen>(
		manager: EntityManager,
		ownerId: Account['id'],
		save: CorrectionSave | undefined,
		choose: () => Promise<Chosen>,
	): Promise<{saved: SavedCorrection} | {saved: null; chosen: Chosen}> {
		const saved = await this.findSaved(manager, ownerId, save);
		if (saved) return {saved};
		try {
			return {saved: null, chosen: await choose()};
		} catch (error) {
			const nothingToChoose = error instanceof WispError && error.status === 404;
			const savedMeanwhile = nothingToChoose ? await this.findSaved(manager, ownerId, save) : null;
			if (!savedMeanwhile) throw error;
			return {saved: savedMeanwhile};
		}
	}
}
