// ECB: quotes units of currency per 1 EUR.
const SYNTHETIC_RATES: Readonly<Record<string, string>> = {GBP: '0.800000', USD: '1.250000', RON: '5.000000'};

export function syntheticEcbCsv(
	currency: string,
	from: string,
	to: string,
	holidays: ReadonlySet<string> = new Set(),
): string {
	const rows = ['KEY,FREQ,CURRENCY,CURRENCY_DENOM,EXR_TYPE,EXR_SUFFIX,TIME_PERIOD,OBS_VALUE'];
	const rate = SYNTHETIC_RATES[currency];
	for (let date = new Date(`${from}T00:00:00.000Z`); date <= new Date(`${to}T00:00:00.000Z`);) {
		const weekday = date.getUTCDay();
		if (rate && weekday !== 0 && weekday !== 6 && !holidays.has(date.toISOString().slice(0, 10))) {
			rows.push(
				`EXR.D.${currency}.EUR.SP00.A,D,${currency},EUR,SP00,A,${date.toISOString().slice(0, 10)},${rate}`,
			);
		}
		date.setUTCDate(date.getUTCDate() + 1);
	}
	return `${rows.join('\n')}\n`;
}
