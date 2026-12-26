import {CloudOff, Columns3, FileX, WifiOff} from 'lucide-react';
import {type ReactNode, useEffect, useRef} from 'react';

import {StepPanel} from '@/components/core/step-panel';
import {FailedAt, describeFailure} from '@/components/shared/load-failure';

import {type ShownFailure, problemWords} from '../utils/refusal-copy';
import {FileName} from './file-choice';

const offersColumns = (failure: ShownFailure) =>
  failure.kind === 'refused' && failure.mapFile !== null && failure.code !== 'mapper_unavailable';

function iconOf(failure: ShownFailure) {
  if (offersColumns(failure)) return <Columns3 />;
  if (failure.kind === 'refused') return <FileX />;
  return describeFailure(failure.error).offline ? <WifiOff /> : <CloudOff />;
}

export function ImportProblem({
  failure,
  names,
  kept,
  over,
  actions,
}: {
  failure: ShownFailure;
  names: readonly string[];
  kept: 'files' | 'names' | null;
  over?: boolean;
  actions: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => panel.current!.focus(), [failure]);
  const {title, file, count, text, code} = problemWords(failure, names, kept);
  return (
    <StepPanel
      ref={panel}
      failed
      icon={iconOf(failure)}
      tone={offersColumns(failure) ? 'action' : 'negative'}
      title={title}
      detail={file ? <FileName name={file} /> : count > 1 && `${count} files`}
      note={
        code && (
          <>
            {`${code} · `}
            <FailedAt />
          </>
        )
      }
      over={over}
      actions={actions}
    >
      {text}
    </StepPanel>
  );
}
