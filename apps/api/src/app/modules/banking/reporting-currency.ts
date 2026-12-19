import type {EntityManager} from 'typeorm';

import type {Account} from '@modules/account/account.entity';

export type ReportingOwner = Pick<Account, 'id' | 'baseCurrency' | 'baseCurrencyRevision' | 'baseAmountsRevision'>;

export function totalsCurrency(owner: ReportingOwner): string | null {
	return owner.baseCurrencyRevision === owner.baseAmountsRevision ? owner.baseCurrency : null;
}

export async function settleTotalsCurrency<T>(
	manager: EntityManager,
	owner: ReportingOwner,
	responseFromAmountsAlreadyRead: T,
): Promise<T> {
	if (totalsCurrency(owner) === null || !namesCurrency(responseFromAmountsAlreadyRead))
		return responseFromAmountsAlreadyRead;
	const [current] = await manager.query<Array<Pick<ReportingOwner, 'baseCurrency' | 'baseCurrencyRevision'>>>(
		`SELECT "baseCurrency", "baseCurrencyRevision" FROM "accounts" WHERE "id" = $1`,
		[owner.id],
	);
	const unchanged =
		current?.baseCurrency === owner.baseCurrency && current.baseCurrencyRevision === owner.baseCurrencyRevision;
	return unchanged ? responseFromAmountsAlreadyRead : (withoutCurrency(responseFromAmountsAlreadyRead) as T);
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && (value.constructor === Object || value.constructor === undefined);

function namesCurrency(value: unknown): boolean {
	if (Array.isArray(value)) return value.some(namesCurrency);
	if (!isRecord(value)) return false;
	return Object.entries(value).some(
		([key, entry]) => (key === 'baseCurrency' && entry !== null) || namesCurrency(entry),
	);
}

function withoutCurrency(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(withoutCurrency);
	if (!isRecord(value)) return value;
	return Object.fromEntries(
		Object.entries(value).map(([key, entry]) => [key, key === 'baseCurrency' ? null : withoutCurrency(entry)]),
	);
}

const LOCK_KEY = `hashtext('reporting-currency:' || $1)`;

// apps/api/docs/reporting-currency.md, "Amount writes": taken first, before any transaction row lock.
export async function lockReportingCurrencyForAmountWrites(manager: EntityManager, ownerId: string): Promise<void> {
	await manager.query(`SELECT pg_advisory_xact_lock_shared(${LOCK_KEY})`, [ownerId]);
}

export async function lockReportingCurrencyForChange(manager: EntityManager, ownerId: string): Promise<void> {
	await manager.query(`SELECT pg_advisory_xact_lock(${LOCK_KEY})`, [ownerId]);
}
