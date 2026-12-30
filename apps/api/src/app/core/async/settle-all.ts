export async function settleAll(steps: readonly Promise<unknown>[]): Promise<void> {
	const failures = (await Promise.allSettled(steps)).flatMap((step) =>
		step.status === 'rejected' ? [step.reason as unknown] : [],
	);
	if (failures.length > 1) throw new AggregateError(failures, 'Several steps failed.');
	if (failures.length === 1) throw failures[0];
}
