import type {EntityManager} from 'typeorm';

declare const oneMoment: unique symbol;

export type OneReading = EntityManager & {readonly [oneMoment]: true};

export function fromOneReading<Answer>(
	manager: EntityManager,
	read: (reading: OneReading) => Promise<Answer>,
): Promise<Answer> {
	return manager.transaction('REPEATABLE READ', (transaction) => read(transaction as OneReading));
}
