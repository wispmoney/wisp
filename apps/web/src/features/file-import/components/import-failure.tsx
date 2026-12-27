import {CloudOff, Columns3, FileX, WifiOff} from 'lucide-react';
import {type ComponentProps, useEffect, useRef} from 'react';

import {StepPanel} from '@/components/core/step-panel';
import {FailedAt, describeFailure, failureKey} from '@/components/shared/load-failure';

import {plural} from '../utils/import-format';
import {type ShownFailure, problemWords} from '../utils/refusal-copy';
import {FileName} from './file-choice';
import {ChosenFiles} from './file-words';

const offersColumns = (failure: ShownFailure) =>
  failure.kind === 'refused' && failure.mapFile !== null && failure.code !== 'mapper_unavailable';

function iconOf(failure: ShownFailure) {
  if (offersColumns(failure)) return <Columns3 />;
  if (failure.kind === 'refused') return <FileX />;
  return describeFailure(failure.error).offline ? <WifiOff /> : <CloudOff />;
}

export function FailureMark({failure, code}: {failure: ShownFailure; code: string}) {
  return (
    <>
      {`${code} · `}
      <FailedAt key={failureKey(failure)} />
    </>
  );
}

export function ImportProblem({
  failure,
  files,
  refused,
  ...panel
}: {
  failure: ShownFailure;
  files: readonly File[];
  refused: readonly string[];
} & Pick<ComponentProps<typeof StepPanel>, 'over' | 'instead' | 'actions'>) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!box.current!.matches(':focus-within')) box.current!.focus();
  }, [failure]);
  const {title, file, count, text, code} = problemWords(
    failure,
    refused,
    files.length > 0 ? 'files' : null,
  );
  const named = () => {
    if (files.length > 0 && (files.length === 1 || !file)) return <ChosenFiles files={files} />;
    return file ? <FileName name={file} /> : count > 1 && plural(count, 'file');
  };
  return (
    <StepPanel
      ref={box}
      failed
      icon={iconOf(failure)}
      tone={offersColumns(failure) ? 'action' : 'negative'}
      title={title}
      detail={named()}
      note={code && <FailureMark failure={failure} code={code} />}
      {...panel}
    >
      {text}
    </StepPanel>
  );
}
