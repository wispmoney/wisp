import {useState} from 'react';

import {Button} from '@/components/core/button';

import {type PickedBankId, pickedBank} from '../utils/picked-bank';
import {accountQuestionKey} from '../utils/refusal-copy';
import {AccountQuestions} from './account-questions';
import {FileWords} from './file-words';
import {ImportBankMark} from './import-bank-mark';
import {ImportFrame} from './import-frame';
import {ACCOUNT_QUESTION_TITLE, type ImportStep} from './use-file-import';

export function QuestionStep({
  step,
  bankId,
  isReading,
  onImport,
}: {
  step: Extract<ImportStep, {kind: 'question'}>;
  bankId: PickedBankId;
  isReading: boolean;
  onImport: (choices: Record<string, string>) => void;
}) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const complete = step.questions.every((question) => answers[accountQuestionKey(question)]);
  return (
    <ImportFrame
      title={ACCOUNT_QUESTION_TITLE}
      art={<ImportBankMark large bank={pickedBank(bankId)} />}
      description={<FileWords files={step.files} />}
      body={
        <AccountQuestions
          code={step.code}
          questions={step.questions}
          answers={answers}
          busy={isReading}
          onAnswer={(key, value) => setAnswers((current) => ({...current, [key]: value}))}
        />
      }
      foot={
        <Button
          disabled={!complete}
          busy={isReading}
          busyLabel={step.files.length === 1 ? 'Reading your file' : 'Reading your files'}
          onClick={() => onImport(answers)}
        >
          Continue
        </Button>
      }
    />
  );
}
