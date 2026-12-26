import {useQuery} from '@tanstack/react-query';
import type {
  BankImportAccountCandidate,
  BankImportAccountQuestion,
  BankImportErrorCode,
} from '@wisp/contracts';
import {Plus} from 'lucide-react';
import {useMemo} from 'react';

import {ChoiceRows} from '@/components/core/choice-rows';
import {Mark} from '@/components/core/mark';
import {bankLogoKey, useBankLogos} from '@/features/banking/api/use-bank-logos';
import {bankConnectionsQueryOptions} from '@/features/banking/api/use-get-all-bank-connections';
import type {BankArtwork} from '@/features/banking/components/bank-logo';
import {BankMark} from '@/features/banking/components/bank-mark';
import {accountName, accountSubline, besideName} from '@/features/banking/utils/bank-account-name';

import {accountQuestionKey} from '../utils/refusal-copy';
import {PreviewRows} from './layout-preview';
import {useKnownAccounts} from './use-known-accounts';

export const NEW_ACCOUNT = 'new';

const candidateDetail = (candidate: BankImportAccountCandidate, name: string) =>
  besideName(name, [
    accountSubline(candidate, name),
    candidate.imported ? 'Imported' : candidate.bankName,
  ]);

function useAccountBankArtwork() {
  const {data: connections} = useQuery({...bankConnectionsQueryOptions, enabled: false});
  const logos = useBankLogos(true);
  return useMemo(() => {
    const artwork = new Map<string, BankArtwork | undefined>();
    for (const connection of connections ?? []) {
      const logo = logos[bankLogoKey(connection.aspspName, connection.aspspCountry)];
      for (const account of connection.bankAccounts) artwork.set(account.id, logo);
    }
    return artwork;
  }, [connections, logos]);
}

function questionHint(
  question: BankImportAccountQuestion,
  code: BankImportErrorCode,
  nameOf: (candidate: BankImportAccountCandidate) => string,
) {
  const first = question.candidates[0];
  if (question.layoutPreview)
    return `This file has no header and names no account, so it may not be from ${question.bank}. Check the transactions below look right.`;
  if (code === 'target_account_unconfirmed' && first)
    return `Few of these transactions match what's already in ${nameOf(first)}.`;
  return "The file doesn't name its account, and it could be more than one of yours.";
}

export function AccountQuestions({
  code,
  questions,
  answers,
  busy,
  onAnswer,
}: {
  code: BankImportErrorCode;
  questions: BankImportAccountQuestion[];
  answers: Record<string, string>;
  busy: boolean;
  onAnswer: (key: string, value: string) => void;
}) {
  const artwork = useAccountBankArtwork();
  const known = useKnownAccounts();
  const nameOf = (candidate: BankImportAccountCandidate) =>
    known.get(candidate.bankAccountId)?.name ?? accountName(candidate);
  return questions.map((question) => {
    const key = accountQuestionKey(question);
    const label = `${question.bank} · ${question.currency}`;
    return (
      <section
        key={key}
        role='group'
        aria-label={label}
        className='border-rule font-text not-first:mt-4.5 not-first:border-t not-first:pt-4.5'
      >
        {questions.length > 1 && <h2 className='pb-1 text-nav-title text-ink'>{label}</h2>}
        <p className='pb-2 text-copy text-pretty text-ink-soft'>
          {questionHint(question, code, nameOf)}
        </p>
        {question.layoutPreview && <PreviewRows preview={question.layoutPreview} currency={null} />}
        <ChoiceRows
          label='Account'
          value={answers[key] ?? null}
          onValueChange={(value) => onAnswer(key, value)}
          busy={busy}
          rows={[
            ...question.candidates.map((candidate) => ({
              value: candidate.bankAccountId,
              title: nameOf(candidate),
              detail: candidateDetail(candidate, nameOf(candidate)),
              mark: (
                <BankMark
                  round
                  name={candidate.bankName}
                  artwork={artwork.get(candidate.bankAccountId)}
                />
              ),
            })),
            ...(question.newAccount
              ? [
                  {
                    value: NEW_ACCOUNT,
                    title: 'A new account',
                    detail: 'Keeps these transactions separate',
                    mark: <Mark size='bank' icon={<Plus />} />,
                  },
                ]
              : []),
          ]}
        />
      </section>
    );
  });
}
