import type {BankAccountJoinCandidate, BankAccountJoinRequest} from '@wisp/contracts';

export type JoinEntry = {
  importedAccountId: string;
  candidates: [BankAccountJoinCandidate, ...BankAccountJoinCandidate[]];
};

export type JoinChoices = Partial<Record<string, string | null>>;

export function joinEntries(candidates: BankAccountJoinCandidate[]) {
  const entries = new Map<string, JoinEntry>();
  for (const candidate of candidates) {
    const {importedAccountId} = candidate;
    const entry = entries.get(importedAccountId);
    if (entry) entry.candidates.push(candidate);
    else entries.set(importedAccountId, {importedAccountId, candidates: [candidate]});
  }
  return [...entries.values()];
}

export function chosenIn({importedAccountId, candidates}: JoinEntry, choices: JoinChoices) {
  const chosen = choices[importedAccountId];
  if (chosen !== undefined && candidates.some((one) => one.syncedAccountId === chosen))
    return chosen;
  if (chosen === null) return null;
  return candidates.find(({match}) => match === 'iban')?.syncedAccountId ?? null;
}

export function joinAnswer(entries: JoinEntry[], choices: JoinChoices): BankAccountJoinRequest {
  const answer: BankAccountJoinRequest = {join: [], keepApart: []};
  for (const entry of entries) {
    const chosen = chosenIn(entry, choices);
    for (const {importedAccountId, syncedAccountId} of entry.candidates)
      answer[syncedAccountId === chosen ? 'join' : 'keepApart'].push({
        importedAccountId,
        syncedAccountId,
      });
  }
  return answer;
}
