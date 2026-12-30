import {useRouter} from '@tanstack/react-router';
import {type ReactNode, useEffect, useRef, useState} from 'react';

import {Layer} from '@/components/core/layer';
import {StepMovement} from '@/components/core/step-movement';
import type {
  BankTransactionSearchParams,
  OrganizeStep,
} from '@/features/banking/types/bank-transaction';
import {scrollerOf} from '@/utils/scroller-of';

import {type Organizing, organizingIn, stepBefore, useOrganize} from '../../hooks/use-organize';
import {DeleteTag} from './delete-tag';
import {EditTag} from './edit-tag';
import {ChooseMergeTarget, MergeTag} from './merge-tag';
import {NewTag} from './new-tag';
import {type Left, OrganizeContext} from './organize-form';
import {TagList} from './tag-list';
import {TagOf} from './tag-of';

type Screen = {
  title: string;
  place: number;
  isForm?: boolean;

  content: ReactNode;
};

function screenOf({step, tag, into}: Organizing): Screen {
  switch (step) {
    case 'tags':
      return {title: 'Tags', place: 0, content: <TagList />};
    case 'new-tag':
      return {title: 'New tag', place: 1, isForm: true, content: <NewTag />};
    case 'edit-tag':
      return {
        title: 'Edit tag',
        place: 1,
        isForm: true,
        content: (
          <TagOf id={tag}>
            {(found, {hasOthers}) => <EditTag tag={found} hasOthers={hasOthers} />}
          </TagOf>
        ),
      };
    case 'merge-tag':
      if (!into)
        return {
          title: 'Merge into',
          place: 2,
          content: <TagOf id={tag}>{(found) => <ChooseMergeTarget tag={found} />}</TagOf>,
        };
      return {
        title: 'Merge tags',
        place: 3,
        isForm: true,
        content: (
          <TagOf id={tag} other={into}>
            {(found, {other}) => other && <MergeTag tag={found} target={other} />}
          </TagOf>
        ),
      };
    case 'delete-tag':
      return {
        title: 'Delete tag',
        place: 2,
        isForm: true,
        content: <TagOf id={tag}>{(found) => <DeleteTag tag={found} />}</TagOf>,
      };
  }
}

const isFirstPage = ({state}: ReturnType<typeof useRouter>) => !state.resolvedLocation;
const keyOf = (asked: Organizing | null) => asked && JSON.stringify(asked);

export function Organize({
  search,
  opener,
}: {
  search: BankTransactionSearchParams;
  opener: () => HTMLElement | null;
}) {
  const router = useRouter();
  const asked = organizingIn(search);
  const open = asked !== null;
  const key = keyOf(asked);
  const [visit, setVisit] = useState({asked, key, run: 0});
  const [alreadyOpen] = useState(open && isFirstPage(router));
  if (key !== visit.key)
    setVisit({asked: asked ?? visit.asked, key, run: open ? visit.run + 1 : visit.run});
  const {run} = visit;
  const organize = useOrganize(asked);
  const [foot, setFoot] = useState<HTMLElement | null>(null);
  const [said, setSaid] = useState<{words: string; on: OrganizeStep} | null>(null);
  const left = useRef(new Map<string | undefined, Left>());
  const latest = useRef({run, open});
  useEffect(() => {
    latest.current = {run, open};
    return () => {
      latest.current = {run, open: false};
    };
  }, [run, open]);
  const entry = () => router.history.location.state.__TSR_key;
  const returnedTo = () => left.current.get(entry());
  const leaveBy = (link: HTMLElement) =>
    left.current.set(entry(), {
      top: scrollerOf(link)!.scrollTop,
      link: link.dataset.opens!,
    });

  const shown = asked ?? visit.asked;
  const screen = shown && screenOf(shown);
  return (
    <Layer
      centred
      open={open}
      alreadyOpen={alreadyOpen}
      fillsPhone
      title={screen?.title ?? ''}
      opener={opener}
      onClose={organize.close}
      onBack={asked && stepBefore(asked) ? organize.back : undefined}
      onClosed={() => setSaid(null)}
      footer={screen?.isForm && <div ref={setFoot} data-late-foot className='w-full' />}
    >
      {screen && (
        <OrganizeContext
          value={{
            foot,
            said: said?.on === shown.step ? said.words : null,
            isLive: () => latest.current.open && latest.current.run === run,
            backToTargets: (words) => {
              setSaid({words, on: 'merge-tag'});
              organize.back();
            },
            goTo: (to, by) => {
              if (by) leaveBy(by);
              setSaid(null);
              organize.goTo(to);
            },
            toTags: (words) => {
              setSaid(words === undefined ? null : {words, on: 'tags'});
              organize.toTags();
            },
            leaveBy,
            returnedTo,
          }}
        >
          <StepMovement
            step={keyOf(shown)!}
            place={screen.place}
            topBefore={() => returnedTo()?.top}
          >
            <div key={run}>{screen.content}</div>
          </StepMovement>
        </OrganizeContext>
      )}
    </Layer>
  );
}
