import {useId, useRef, useState} from 'react';

import {Button} from '@/components/core/button';
import {Layer} from '@/components/core/layer';
import {BoneOver, WordBone} from '@/components/core/line-bone';
import {RowLine} from '@/components/core/row';
import {LoadingLabel} from '@/components/shared/loading';

import {useListNames} from '../api/use-account-names';
import type {ListNames, ListedAccount, ListedGroup} from '../utils/scope-notes';

type AccountsButtonProps = {
  title: string;
  names: (id: string) => string;
  groups: (names: ListNames) => ListedGroup[];
  live?: boolean;
  bleeds?: 'words';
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
  const isNaming = listed.some(({accounts}) => accounts.some(({name}) => name === undefined));
  const last = listed[listed.length - 1];
  return (
    <div
      aria-busy={isNaming || undefined}
      data-ends-in-rows={last?.note || last?.action ? undefined : ''}
    >
      {listed.map((group, i) => (
        <AccountGroup key={i} {...group} isNaming={isNaming} onLeave={onLeave} />
      ))}
      {isNaming && <LoadingLabel>Loading accounts</LoadingLabel>}
    </div>
  );
}

const byName = (a: ListedAccount, b: ListedAccount) => (a.name ?? '').localeCompare(b.name ?? '');

function AccountGroup({
  title,
  accounts,
  note,
  action,
  isNaming,
  onLeave,
}: ListedGroup & {isNaming: boolean; onLeave: () => void}) {
  const headingId = useId();
  const listed = [...accounts].sort(byName);
  return (
    <section
      aria-labelledby={title && headingId}
      className='not-first:mt-4 not-first:border-t not-first:border-rule not-first:pt-4'
    >
      {title && (
        <h3 id={headingId} className='pb-1 font-text text-group text-ink-quiet'>
          {title}
        </h3>
      )}
      <ul aria-hidden={isNaming || undefined}>
        {listed.map(({id, name, detail}) => (
          <li key={id}>
            <RowLine
              look='wrapped'
              wholeTitle
              title={isNaming ? <WordBone words='Account' /> : name}
              value={
                <span className='text-detail whitespace-normal text-ink-quiet'>
                  {isNaming && detail ? <WordBone words={detail} /> : detail}
                </span>
              }
            />
          </li>
        ))}
      </ul>
      {note && <p className='pt-1 text-detail text-pretty text-ink-quiet'>{note}</p>}
      {action && (
        <div className='pt-1'>
          {isNaming ? (
            <BoneOver>
              <Button variant='soft'>{action.label}</Button>
            </BoneOver>
          ) : (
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
          )}
        </div>
      )}
    </section>
  );
}
