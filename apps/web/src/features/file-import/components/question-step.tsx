import {Button} from '@/components/core/button';

import {readingWords} from '../utils/import-format';
import {type PickedBankId, pickedBank} from '../utils/picked-bank';
import {accountQuestionKey} from '../utils/refusal-copy';
import {AccountQuestions} from './account-questions';
import {ChosenFiles, FileWords} from './file-words';
import {ImportBankMark} from './import-bank-mark';
import {ImportFrame} from './import-frame';
import {ACCOUNT_QUESTION_TITLE, type ImportStep} from './use-file-import';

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
      title={ACCOUNT_QUESTION_TITLE}
      art={<ImportBankMark large bank={pickedBank(bankId)} />}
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
          {step.files.length > 1 && (
            <div className='pt-3.5'>
              <ChosenFiles files={step.files} />
            </div>
          )}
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
