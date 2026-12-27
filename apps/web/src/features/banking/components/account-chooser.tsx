import {Landmark} from 'lucide-react';
import {useRef, useState} from 'react';
import {flushSync} from 'react-dom';

import {Button, TextLink} from '@/components/core/button';
import {Choice, ChoiceBones} from '@/components/core/choice';
import {FailedLoad} from '@/components/core/failed-load';
import {Layer} from '@/components/core/layer';
import {WordBone} from '@/components/core/line-bone';
import {StateBlock} from '@/components/core/state-block';
import type {Failure} from '@/hooks/use-held-failure';
import {cn} from '@/utils/cn';

import {countOf} from '../utils/count-of';
import type {ReportAccount} from '../utils/report-account';
import {AccountMark} from './account-mark';

type AccountChooserProps = {
  open: boolean;
  opener: HTMLElement | null;
  onClose: () => void;
  accounts: ReportAccount[] | undefined;
  failure?: Failure;
  value: string[] | undefined;
  onChoose: (bankAccountIds: string[] | undefined) => void;
};

export function AccountChooser({
  open,
  opener,
  onClose,
  accounts,
  failure,
  value,
  onChoose,
}: AccountChooserProps) {
  const [draft, setDraft] = useState(value);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setDraft(value);
  }
  const listed = accounts?.map(({id}) => id) ?? [];
  const ticked = draft ? listed.filter((id) => draft.includes(id)) : listed;
  const isEvery = ticked.length === listed.length;
  const toggle = (id: string) =>
    setDraft(ticked.includes(id) ? ticked.filter((one) => one !== id) : [...ticked, id]);
  const canSelectAll = accounts ? !isEvery : draft !== undefined;
  const canClear = accounts ? ticked.length > 0 : true;
  const selectAll = useRef<HTMLButtonElement>(null);
  const clear = useRef<HTMLButtonElement>(null);
  const tickAll = () => {
    flushSync(() => setDraft(undefined));
    clear.current!.focus();
  };
  const tickNone = () => {
    flushSync(() => setDraft([]));
    selectAll.current!.focus();
  };

  return (
    <Layer
      open={open}
      title='Accounts'
      opener={opener}
      onClose={onClose}
      footer={
        <Button
          disabled={ticked.length === 0}
          onClick={() => {
            onChoose(isEvery ? undefined : ticked);
            onClose();
          }}
        >
          {isEvery ? 'Show all accounts' : `Show ${countOf(ticked.length, 'account', 'accounts')}`}
        </Button>
      }
    >
      {failure && (
        <div className='py-3'>
          <FailedLoad
            title="Couldn't load bank accounts"
            titleAs='h3'
            showsCode
            failure={failure}
          />
        </div>
      )}
      {!failure && accounts?.length === 0 && (
        <StateBlock
          size='section'
          icon={<Landmark />}
          title='No accounts to choose from'
          detail="Hidden accounts aren't in reports. You can show them again in Accounts."
          action={<TextLink to='/accounts'>Open Accounts</TextLink>}
        />
      )}
      {!failure && accounts?.length !== 0 && (
        <div className='flex flex-wrap items-center gap-x-6 font-text pointer-coarse:min-h-touch'>
          <p
            role={accounts && 'status'}
            className='mr-auto text-detail text-ink-quiet tabular-nums'
          >
            {accounts ? `${ticked.length} of ${listed.length}` : <WordBone className='w-10' />}
          </p>
          <Button
            ref={selectAll}
            variant='text'
            disabled={!accounts}
            className={cn(!canSelectAll && 'invisible')}
            onClick={tickAll}
          >
            Select all
          </Button>
          <Button
            ref={clear}
            variant='text'
            disabled={!accounts}
            className={cn(!canClear && 'invisible')}
            onClick={tickNone}
          >
            Clear
          </Button>
        </div>
      )}
      {!failure && !accounts && <ChoiceBones detailed label='Loading accounts…' count={3} />}
      {!failure &&
        accounts?.map((account) => {
          const {id, name, bankName, freshness} = account;
          return (
            <Choice
              key={id}
              many
              checked={ticked.includes(id)}
              mark={<AccountMark account={account} />}
              detail={[bankName ? `${bankName} · ${freshness}` : freshness]}
              onClick={() => toggle(id)}
            >
              {name}
            </Choice>
          );
        })}
    </Layer>
  );
}
