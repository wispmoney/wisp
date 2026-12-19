import {Processor, WorkerHost} from '@nestjs/bullmq';

import {CORRECTION_UNDO_QUEUE} from '@core/queue/queue.constants';

import {BankAccountJoinUndoService} from '../join-undo/bank-account-join-undo.service';
import {CorrectionUndoService} from './correction-undo.service';

@Processor(CORRECTION_UNDO_QUEUE)
export class CorrectionUndoCleanupProcessor extends WorkerHost {
	constructor(
		private readonly correctionUndoService: CorrectionUndoService,
		private readonly joinUndoService: BankAccountJoinUndoService,
	) {
		super();
	}

	async process(): Promise<void> {
		await this.correctionUndoService.deleteOld();
		await this.joinUndoService.deleteOld();
	}
}
