import type {ReportScope} from '@wisp/contracts';

export const reportScope = (
  from: string | null,
  through: string | null,
  bankAccountIds: string[] = [],
): ReportScope => ({
  bankAccountIds,
  from,
  through,
  heldBackBy: [],
  outOfDate: [],
  newAccounts: [],
  missingDays: [],
});
