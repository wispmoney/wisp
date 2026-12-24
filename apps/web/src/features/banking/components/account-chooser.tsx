import {useState} from 'react';

import {Button} from '@/components/core/button';
import {Choice, ChoiceBones} from '@/components/core/choice';
import {FailedLoad} from '@/components/core/failed-load';
import {Layer} from '@/components/core/layer';
import {WidestLabel} from '@/components/core/widest-label';
import type {Failure} from '@/hooks/use-held-failure';

import type {ReportAccount} from '../utils/report-account';
import {BankMark} from './bank-mark';

type AccountChooserProps = {
  open: boolean;
  opener: HTMLElement | null;
  onClose: () => void;
  accounts: ReportAccount[] | undefined;
  failure?: Failure;
  value: string[] | undefined;
  onChoose: (bankAccountIds: string[] | undefined) => void;
};

const EVERY = 'Select all';
const NONE = 'Clear';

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
  const plural = ticked.length === 1 ? 'account' : 'accounts';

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
          {isEvery ? 'Show all accounts' : `Show ${ticked.length} ${plural}`}
        </Button>
      }
    >
      {failure && (
        <FailedLoad
          title="Couldn't load bank accounts"
          titleAs='h3'
          showsCode
          failure={failure}
          className='py-3'
        />
      )}
      {!failure && !accounts && <ChoiceBones label='Loading accounts…' count={3} />}
      {!failure && accounts && (
        <>
          <div className='flex flex-wrap items-center justify-between gap-x-4 font-text'>
            <p role='status' className='text-detail text-ink-quiet tabular-nums'>
              {`${ticked.length} of ${listed.length}`}
            </p>
            <Button variant='text' onClick={() => setDraft(isEvery ? [] : undefined)}>
              <WidestLabel labels={[EVERY, NONE]} className='justify-items-end'>
                {isEvery ? NONE : EVERY}
              </WidestLabel>
            </Button>
          </div>
          {accounts.map(({id, name, bankName, artwork, freshness}) => (
            <Choice
              key={id}
              many
              checked={ticked.includes(id)}
              mark={<BankMark round name={bankName} artwork={artwork} />}
              detail={[bankName ? `${bankName} · ${freshness}` : freshness]}
              onClick={() => toggle(id)}
            >
              {name}
            </Choice>
          ))}
        </>
      )}
    </Layer>
  );
}
