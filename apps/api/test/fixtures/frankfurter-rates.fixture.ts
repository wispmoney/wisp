const DAY_MS = 86_400_000;
const WEEKDAY_RATE = 4;
const WEEKEND_RATE = 5;
const WITHOUT_WEEKENDS = ['TWD'];

const isWeekend = (day: number) => [0, 6].includes(new Date(day).getUTCDay());

// Frankfurter: quotes units of currency per 1 EUR, on weekends too for some currencies. A range starting on a day without a rate begins with the last rate before it.
export function syntheticFrankfurterRates(
	quote: string,
	from: string,
	to: string,
): Array<{date: string; base: 'EUR'; quote: string; rate: number}> {
	const hasRate = (day: number) => !isWeekend(day) || !WITHOUT_WEEKENDS.includes(quote);
	let first = Date.parse(from);
	while (!hasRate(first)) first -= DAY_MS;

	const rates = [];
	for (let day = first; day <= Date.parse(to); day += DAY_MS) {
		if (!hasRate(day)) continue;
		rates.push({
			date: new Date(day).toISOString().slice(0, 10),
			base: 'EUR' as const,
			quote,
			rate: isWeekend(day) ? WEEKEND_RATE : WEEKDAY_RATE,
		});
	}
	return rates;
}
