import {CalendarClock, FileUp, Landmark, LogIn} from 'lucide-react';
import {useRef, useState} from 'react';

import {Button} from '@/components/core/button';
import {FailingLine} from '@/components/core/gives-way';
import {Mark} from '@/components/core/mark';
import {Ribbon} from '@/components/core/ribbon';
import {Row} from '@/components/core/row';
import {WayBone} from '@/components/core/row-bones';
import {ScrollArea} from '@/components/core/scroll-area';
import {SearchList} from '@/components/core/search-list';
import {StepFrame, StepPage, StepPoint} from '@/components/core/step-page';
import {useEscape} from '@/hooks/use-escape';

import {Chapter, LONG_NAME, Specimen, Specimens, UNBROKEN} from './parts';

const nothing = () => undefined;
const LAND = <Mark size='way' tone='var(--color-action)' icon={<Landmark />} />;
const FILE = <Mark size='way' tone='var(--color-action)' icon={<FileUp />} />;

type Shown = {
  second?: boolean;
  holdsFoot?: boolean;
  roomy?: boolean;
  busy?: boolean;
  failed?: boolean;
  long?: boolean;
};

const FIRST: Shown = {};
const STATES = {
  first: ['First step, then the next', FIRST],
  busy: ['On its way: Back and Close wait', {second: true, busy: true}],
  failed: ['Failed in place', {second: true, failed: true}],
  roomy: ['Room kept for a longer title', {second: true, roomy: true}],
  'holds-foot': ['The way on stays while content arrives', {second: true, holdsFoot: true}],
  long: ['A long name', {second: true, long: true}],
} satisfies Record<string, [words: string, state: Shown]>;
type StateName = keyof typeof STATES;

function StepSample({state, onClose}: {state: StateName; onClose: () => void}) {
  const initial: Shown = STATES[state][1];
  const [{second, busy = false, failed, long}, setShown] = useState(initial);
  const {roomy, holdsFoot} = initial;
  useEscape(onClose);
  const name = long ? `${LONG_NAME} ${UNBROKEN}` : 'Example Bank';
  return (
    <div data-sample={`step-page-${state}`} className='fixed inset-0 z-50'>
      <StepFrame
        label='Sample steps'
        step={second ? 'second' : 'first'}
        place={second ? 1 : 0}
        leave={
          second
            ? {label: 'Back', onLeave: () => setShown(FIRST)}
            : {label: 'Catalogue', onLeave: onClose}
        }
        onClose={onClose}
        locked={busy}
        quiet={
          <Button variant='text' tone='quiet'>
            What happens with your data
          </Button>
        }
      >
        {second ? (
          <StepPage
            kicker='Bank sync'
            holdsFoot={holdsFoot}
            title={`Connect ${name}`}
            art={LAND}
            intro='You approve access there, then come back here.'
            room={
              roomy
                ? [{title: LONG_NAME, intro: 'New transactions arrive by themselves.'}]
                : undefined
            }
            foot={
              <>
                <Button busy={busy} busyLabel={`Taking you to ${name}…`} failed={failed}>
                  Continue to {name}
                </Button>
                <div className='w-full pt-2.5 text-detail'>
                  <FailingLine
                    failure={{
                      text: failed ? "Couldn't start. Try again in a moment." : undefined,
                      room: ["Couldn't start. Try again in a moment."],
                    }}
                  >
                    You can stop at any time.
                  </FailingLine>
                </div>
              </>
            }
          >
            <StepPoint icon={<CalendarClock />} title='Access ends by itself'>
              Your bank sets the date.
            </StepPoint>
            <StepPoint icon={<LogIn />} title='You approve it with your bank'>
              Enable Banking&apos;s page opens first and takes you to your bank. Wisp never asks for
              your bank password.
            </StepPoint>
          </StepPage>
        ) : (
          <StepPage opens title='Add data' art={<Ribbon look='weave' />}>
            <Row
              look='way'
              leading={LAND}
              title='Connect a bank'
              detail='Automatic updates'
              onClick={() => setShown({second: true})}
            />
          </StepPage>
        )}
      </StepFrame>
    </div>
  );
}

function StepPages() {
  const [shown, setShown] = useState<StateName | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  return (
    <div className='flex flex-wrap gap-2.5'>
      {Object.entries(STATES).map(([state, [words]]) => (
        <Button
          key={state}
          variant='soft'
          data-sample={`step-page-${state}-open`}
          onClick={(event) => {
            opener.current = event.currentTarget;
            setShown(state as StateName);
          }}
        >
          {words}
        </Button>
      ))}
      {shown && (
        <StepSample
          state={shown}
          onClose={() => {
            setShown(null);
            opener.current?.focus();
          }}
        />
      )}
    </div>
  );
}

function PageArea() {
  const [isShown, setIsShown] = useState(false);
  return (
    <div className='mt-2.5'>
      <Button variant='soft' data-sample='scroll-page-open' onClick={() => setIsShown(true)}>
        A page that scrolls as a whole
      </Button>
      {isShown && (
        <div data-sample='scroll-page' className='fixed inset-0 z-50 bg-paper'>
          <ScrollArea isPage label='Sample page' className='h-dvh'>
            <div className='p-6 font-text'>
              <Button variant='soft' onClick={() => setIsShown(false)}>
                Close
              </Button>
              <p className='py-3'>{LONG_NAME.repeat(80)}</p>
            </div>
          </ScrollArea>
        </div>
      )}
    </div>
  );
}

function Ribbons() {
  return (
    <Specimens>
      {(['weave', 'edge'] as const).map((look) => (
        <Specimen key={look} state={look === 'weave' ? 'Opens a page of steps' : 'Along an edge'}>
          <div
            data-sample={`ribbon-${look}`}
            className='flex h-56 flex-col justify-end [contain:paint]'
          >
            <div className='relative'>
              <Ribbon look={look} />
            </div>
          </div>
        </Specimen>
      ))}
    </Specimens>
  );
}

function Ways() {
  return (
    <Specimens>
      <Specimen state='Ways to start'>
        <div data-sample='row-way'>
          <Row
            look='way'
            leading={LAND}
            title='Connect a bank'
            detail='Automatic updates'
            onClick={nothing}
          />
          <Row
            look='way'
            leading={FILE}
            title='Import statements'
            detail='Upload a file from your bank'
            onClick={nothing}
          />
        </div>
      </Specimen>
      <Specimen state='Mark of a way to start'>
        <Mark data-sample='mark-way' size='way' icon={<Landmark />} />
      </Specimen>
      <Specimen state='Long, unbroken and while the second way loads'>
        <div data-sample='row-way-long'>
          <Row
            look='way'
            leading={FILE}
            title={`Continue: ${UNBROKEN}.xml`}
            detail={LONG_NAME}
            onClick={nothing}
          />
          <div data-sample='way-bone'>
            <WayBone />
          </div>
        </div>
      </Specimen>
      <Specimen state='A list whose choices lead on, with a note at the end'>
        <div data-sample='search-list-leads-on'>
          <SearchList
            leadsOn
            label='Search sample banks'
            value={null}
            onValueChange={nothing}
            empty='No bank with this name'
            items={['Example Bank', LONG_NAME, UNBROKEN].map((label) => ({
              value: label,
              label,
              note: 'Netherlands',
            }))}
          />
        </div>
      </Specimen>
    </Specimens>
  );
}

export function StepParts() {
  return (
    <>
      <Chapter id='step-pages' title='Page of steps'>
        <StepPages />
        <PageArea />
      </Chapter>
      <Chapter id='ribbons' title='Ribbon'>
        <Ribbons />
      </Chapter>
      <Chapter id='ways' title='Ways to start'>
        <Ways />
      </Chapter>
    </>
  );
}
