import {Button} from '@/components/core/button';

import {readingWords} from '../utils/import-format';
import {ACCOUNT_QUESTION_TITLE, type ImportStep} from '../utils/import-step';
import {type PickedBankId, pickedBank} from '../utils/picked-bank';
import {accountQuestionKey} from '../utils/refusal-copy';
import {AccountQuestions} from './account-questions';
import {ChosenFiles, FileWords} from './file-words';
import {ImportBankMark} from './import-bank-mark';
import {ImportFrame} from './import-frame';

export function QuestionStep({
  step,
  bankId,
  isReading,
  onAnswers,
  onImport,
}: {
  step: Extract<ImportStep, {kind: 'question'}>;
  bankId: PickedBankId;
  isReading: boolean;
  onAnswers: (answers: Record<string, string>) => void;
  onImport: (choices: Record<string, string>) => void;
}) {
  const {answers = {}} = step;
  const complete = step.questions.every((question) => answers[accountQuestionKey(question)]);
  return (
    <ImportFrame
      setupStep={2}
      title={ACCOUNT_QUESTION_TITLE}
      art={<ImportBankMark size='way' bank={pickedBank(bankId)} />}
      description={<FileWords files={step.files} />}
      body={
        <>
          <AccountQuestions
            code={step.code}
            questions={step.questions}
            answers={answers}
            busy={isReading}
            onAnswer={(key, value) => onAnswers({...answers, [key]: value})}
          />
          <ChosenFiles isApart files={step.files} />
        </>
      }
      foot={
        <Button
          disabled={!complete}
          busy={isReading}
          busyLabel={readingWords(step.files)}
          onClick={() => onImport(answers)}
        >
          Continue
        </Button>
      }
    />
  );
}
