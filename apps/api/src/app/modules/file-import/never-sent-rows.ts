import {type MatchIncomingRow, type MatchOutcome, matchDay} from '@modules/banking/bank-transaction-matcher';
import {type FinalSyncDays, isFinalSyncDay} from '@modules/banking/sync-coverage';

export type ImportOutcome = MatchOutcome | {kind: 'notInBank'; candidateIds: string[]};

export function decideOnFinalDays(
	rows: readonly Pick<MatchIncomingRow, 'bookingDate' | 'valueDate'>[],
	outcomes: readonly MatchOutcome[],
	finalDays: FinalSyncDays | null,
): ImportOutcome[] {
	return outcomes.map((outcome, index) =>
		outcome.kind === 'matched' || !isFinalSyncDay(matchDay(rows[index]), finalDays)
			? outcome
			: {kind: 'notInBank', candidateIds: outcome.kind === 'doubtful' ? outcome.candidateIds : []},
	);
}
