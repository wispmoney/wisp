import {useId, useRef, useState} from 'react';

import {Button} from '@/components/core/button';
import {Layer} from '@/components/core/layer';
import {WordBone} from '@/components/core/line-bone';
import {RowLine} from '@/components/core/row';
import {BoneGrid} from '@/components/core/row-bones';
import {LoadingLabel} from '@/components/shared/loading';

import {useListNames} from '../api/use-account-names';
import type {ListNames, ListedAccount, ListedGroup} from '../utils/scope-notes';

type AccountsButtonProps = {
  title: string;
  names: (id: string) => string;
  groups: (names: ListNames) => ListedGroup[];
  live?: boolean;
  height?: 'row' | 'line';
  'data-report-opener'?: string;
};

export function AccountsButton({title, names, groups, live = true, ...props}: AccountsButtonProps) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button
        ref={button}
        variant='text'
        aria-haspopup='dialog'
        onClick={() => setOpen(true)}
        {...props}
      >
        {title}
      </Button>
      {live && (
        <Layer
          open={open}
          title={title}
          onClose={() => setOpen(false)}
          opener={() => button.current}
          startsAtOpener
        >
          <AccountGroups names={names} groups={groups} onLeave={() => setOpen(false)} />
        </Layer>
      )}
    </>
  );
}

function AccountGroups({
  names,
  groups,
  onLeave,
}: Pick<AccountsButtonProps, 'names' | 'groups'> & {onLeave: () => void}) {
  const listNames = useListNames(names);
  const listed = groups(listNames);
  const accounts = listed.flatMap((group) => group.accounts);
  if (accounts.some(({name}) => name === undefined)) return <NameBones count={accounts.length} />;
  return listed.map((group, i) => <AccountGroup key={i} {...group} onLeave={onLeave} />);
}

const NameBones = ({count}: {count: number}) => (
  <div aria-busy>
    <LoadingLabel>Loading accounts</LoadingLabel>
    <BoneGrid count={count}>
      {() => (
        <RowLine look='wrapped' title={<WordBone words={'Example\u00a0Account'} />} value='' />
      )}
    </BoneGrid>
  </div>
);

const byName = (a: ListedAccount, b: ListedAccount) => (a.name ?? '').localeCompare(b.name ?? '');

function AccountGroup({
  title,
  accounts,
  note,
  action,
  onLeave,
}: ListedGroup & {onLeave: () => void}) {
  const headingId = useId();
  const listed = [...accounts].sort(byName);
  return (
    <section aria-labelledby={title && headingId} className='not-first:pt-6'>
      {title && (
        <h3 id={headingId} className='pb-1 font-text text-group text-ink-quiet'>
          {title}
        </h3>
      )}
      <ul>
        {listed.map(({id, name, detail}) => (
          <li key={id}>
            <RowLine
              look='wrapped'
              wholeTitle
              title={name}
              value={<span className='text-detail whitespace-normal text-ink-quiet'>{detail}</span>}
            />
          </li>
        ))}
      </ul>
      {note && <p className='pt-1 text-detail text-balance text-ink-quiet'>{note}</p>}
      {action && (
        <div className='pt-1'>
          <Button
            variant='soft'
            aria-label={action.spoken}
            onClick={() => {
              onLeave();
              action.onPress();
            }}
          >
            {action.label}
          </Button>
        </div>
      )}
    </section>
  );
}
