import {useState} from 'react';

import {Button} from '@/components/ui/button';

import {accountQuestionKey} from '../utils/refusal-copy';
import {AccountQuestions} from './account-questions';
import {ImportFrame} from './import-frame';
import {ACCOUNT_QUESTION_TITLE, type ImportStep} from './use-file-import';

export function QuestionStep({
  step,
  onCancel,
  onImport,
}: {
  step: Extract<ImportStep, {kind: 'question'}>;
  onCancel: () => void;
  onImport: (choices: Record<string, string>) => void;
}) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const complete = step.questions.every((question) => answers[accountQuestionKey(question)]);
  return (
    <ImportFrame
      title={ACCOUNT_QUESTION_TITLE}
      body={
        <AccountQuestions
          code={step.code}
          questions={step.questions}
          answers={answers}
          onAnswer={(key, value) => setAnswers((current) => ({...current, [key]: value}))}
        />
      }
      footer={
        <>
          <Button variant='outline' onClick={onCancel} className='order-2 wide:order-1'>
            Cancel
          </Button>
          <Button
            disabled={!complete}
            onClick={() => onImport(answers)}
            className='order-1 wide:order-2'
          >
            Continue
          </Button>
        </>
      }
    />
  );
}
