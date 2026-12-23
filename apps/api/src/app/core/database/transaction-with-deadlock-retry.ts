import {Logger} from '@nestjs/common';
import {type DataSource, type EntityManager, QueryFailedError} from 'typeorm';

const MAX_ATTEMPTS = 3;
const DEADLOCK_DETECTED = '40P01';

const logger = new Logger('DeadlockRetry');

export async function transactionWithDeadlockRetry<T>(
	dataSource: DataSource,
	work: (manager: EntityManager) => Promise<T>,
): Promise<T> {
	for (let attempt = 1; ; attempt += 1) {
		try {
			return await dataSource.transaction(work);
		} catch (error) {
			if (!isDeadlock(error) || attempt === MAX_ATTEMPTS) throw error;
			logger.warn(`Postgres cancelled attempt ${attempt} of ${MAX_ATTEMPTS} of a transaction for a deadlock`);
		}
	}
}

function isDeadlock(error: unknown): boolean {
	return error instanceof QueryFailedError && (error.driverError as {code?: string}).code === DEADLOCK_DETECTED;
}
