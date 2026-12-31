import {Wallet} from 'lucide-react';
import {Fragment, useState} from 'react';

import {Button, TextLink} from '@/components/core/button';
import {Choice, ChoiceBones} from '@/components/core/choice';
import {FailedLoad} from '@/components/core/failed-load';
import {Layer, type LayerProps} from '@/components/core/layer';
import {WordBone} from '@/components/core/line-bone';
import {StateBlock} from '@/components/core/state-block';
import {WidestLabel} from '@/components/core/widest-label';
import type {Failure} from '@/hooks/use-held-failure';
import {formatCount} from '@/utils/count';
import {countLabel} from '@/utils/count-label';
import {DOT} from '@/utils/dotted';

import type {ReportAccount} from '../utils/report-account';
import {AccountMark} from './account-mark';

type AccountChooserProps = {
  open: boolean;
  opener: LayerProps['opener'];
  startsAtOpener?: boolean;
  onClose: () => void;
  accounts: ReportAccount[] | undefined;
  failure?: Failure;
  value: string[] | undefined;
  onChoose: (bankAccountIds: string[] | undefined) => void;
};

export function AccountChooser({
  open,
  opener,
  startsAtOpener,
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
  const isEvery = accounts ? ticked.length === listed.length : draft === undefined;
  const toggle = (id: string) =>
    setDraft(ticked.includes(id) ? ticked.filter((one) => one !== id) : [...ticked, id]);

  return (
    <Layer
      open={open}
      title='Accounts'
      opener={opener}
      startsAtOpener={startsAtOpener}
      onClose={onClose}
      footer={
        <Button
          disabled={ticked.length === 0}
          onClick={() => {
            onChoose(isEvery ? undefined : ticked);
            onClose();
          }}
        >
          {isEvery ? 'Show all accounts' : `Show ${countLabel(ticked.length, 'account')}`}
        </Button>
      }
    >
      {failure && (
        <div className='py-3'>
          <FailedLoad title="Couldn't load bank accounts" titleAs='h3' failure={failure} />
        </div>
      )}
      {!failure && accounts?.length === 0 && (
        <StateBlock
          size='section'
          icon={<Wallet />}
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
            {accounts ? (
              `${formatCount(ticked.length)} of ${formatCount(listed.length)}`
            ) : (
              <WordBone className='w-10' />
            )}
          </p>
          <Button
            variant='text'
            disabled={!accounts}
            onClick={() => setDraft(isEvery ? [] : undefined)}
          >
            <WidestLabel labels={['Select all', 'Clear']} className='justify-items-end'>
              {isEvery ? 'Clear' : 'Select all'}
            </WidestLabel>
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
              detail={[
                <Fragment key='bank'>
                  {bankName}
                  {bankName && freshness !== null && DOT}
                  {freshness === undefined ? (
                    <WordBone words='Imported · up to 30 Sep' />
                  ) : (
                    freshness
                  )}
                </Fragment>,
              ]}
              onClick={() => toggle(id)}
            >
              {name}
            </Choice>
          );
        })}
    </Layer>
  );
}
