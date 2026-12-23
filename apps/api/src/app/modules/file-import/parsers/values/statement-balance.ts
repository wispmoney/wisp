export function balancesAfter(opening: bigint, units: readonly bigint[], closing: bigint): bigint[] | null {
	let running = opening;
	const after = units.map((change) => (running += change));
	return running === closing ? after : null;
}

export type RunningBalanceRow = {units: bigint; balance: bigint};

export function runningBalanceHolds(rows: readonly RunningBalanceRow[], before: bigint | null = null): boolean {
	let previous = before;
	for (const {units, balance} of rows) {
		if (previous !== null && previous + units !== balance) return false;
		previous = balance;
	}
	return true;
}
