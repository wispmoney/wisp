import {
  CalendarClock,
  CloudOff,
  FileCheck,
  FileUp,
  FileX,
  Info,
  Landmark,
  LogIn,
} from 'lucide-react';
import {type ReactNode, useState} from 'react';

import {Button, InlineLink, TextLink} from '@/components/core/button';
import {ChoiceBones} from '@/components/core/choice';
import {CodeBlock} from '@/components/core/code-block';
import {CountStrip} from '@/components/core/count-strip';
import {DEMO_SIGN_UP, DemoStripLook} from '@/components/core/demo-strip-look';
import {DropArea} from '@/components/core/drop-area';
import {TextField} from '@/components/core/field';
import {FailingLine} from '@/components/core/gives-way';
import {ListRoom} from '@/components/core/list-room';
import {Mark} from '@/components/core/mark';
import {NumberedSteps} from '@/components/core/numbered-steps';
import {Ribbon} from '@/components/core/ribbon';
import {Row} from '@/components/core/row';
import {WayBone} from '@/components/core/row-bones';
import {AppScroller, ScrollArea} from '@/components/core/scroll-area';
import {SearchList} from '@/components/core/search-list';
import {StepAction, StepForm, StepLinks, StepNote, StepPhrase} from '@/components/core/step-form';
import {StepFrame, StepHint, StepPage, StepPoint, StepSheet} from '@/components/core/step-page';
import {StepPanel} from '@/components/core/step-panel';
import {Wordmark} from '@/components/core/wordmark';
import {YourLayouts} from '@/features/file-import/components/supported-files';
import {useEscape} from '@/hooks/use-escape';

import {Chapter, LONG_NAME, Specimen, Specimens, UNBROKEN} from './parts';

const nothing = () => undefined;
const LONG_FAILURE =
  'The connection was lost. The import may have gone through. Try again to find out.';
const LIST_PLACE = {current: 0};
const LAND = <Mark size='way' tone='var(--color-action)' icon={<Landmark />} />;
const FILE = <Mark size='way' tone='var(--color-action)' icon={<FileUp />} />;

const FAILED = "Couldn't start. Try again in a moment.";
const TITLE = 'Connect Example Bank';
const LONG_TITLE = `Connect ${LONG_NAME} ${UNBROKEN}`;
const INTRO = 'You approve access there, then come back here.';
const OVERLAY = 'fixed inset-0 z-50 bg-paper';
const LONG_INTRO = `A link is on its way to ${UNBROKEN}@example.com.`;

const STEPS = [
  'Log in and open your account.',
  'Click "Download" (above the list), choose the longest period your bank allows and wait for the file.',
  UNBROKEN,
];

const FIELDS = (
  <>
    <TextField label='Email' />
    <TextField label='Name' />
  </>
);
const OTHER_WAY = (
  <p>
    Already have an account? <InlineLink to='/login'>Log in</InlineLink>
  </p>
);

const FormTop = ({onClose}: {onClose: () => void}) => (
  <>
    <Wordmark />
    <Button variant='text' onClick={onClose}>
      Close
    </Button>
  </>
);

const POINTS = (
  <>
    <StepPoint icon={<CalendarClock />} title='Access ends by itself'>
      Your bank sets the date.
    </StepPoint>
    <StepPoint icon={<LogIn />} title='You approve it with your bank'>
      Enable Banking&apos;s page opens first and takes you to your bank. Wisp never asks for your
      bank password.
    </StepPoint>
  </>
);

const CALM = (
  <FailingLine failure={{text: undefined, room: [FAILED]}}>You can stop at any time.</FailingLine>
);

function Foot({
  name = 'Example Bank',
  children = CALM,
  ...state
}: {
  name?: string;
  busy?: boolean;
  failed?: boolean;
  children?: ReactNode;
}) {
  return (
    <>
      <Button {...state} busyLabel={`Taking you to ${name}…`}>
        Continue to {name}
      </Button>
      <div className='w-full pt-2.5 text-detail'>{children}</div>
    </>
  );
}

type Moves = {show: (sample: SampleName) => void; close: () => void};

const frame = ({close}: Moves) => ({
  label: 'Sample steps',
  onClose: close,
  quiet: (
    <Button variant='text' tone='quiet'>
      What happens with your data
    </Button>
  ),
});
const second = (moves: Moves) => ({
  ...frame(moves),
  step: 'second',
  place: 1,
  leave: {label: 'Back', onLeave: () => moves.show('step-page-first')},
});

const DEMO_LINE = (
  <div data-line-above=''>
    <DemoStripLook place='page'>
      <InlineLink className={DEMO_SIGN_UP} to='/'>
        Sign up free
      </InlineLink>
    </DemoStripLook>
  </div>
);

type SampleName =
  | 'step-page-first'
  | 'step-page-setup'
  | 'step-page-second'
  | 'step-page-busy'
  | 'step-page-above'
  | 'step-page-failed'
  | 'step-page-roomy'
  | 'step-page-holds-foot'
  | 'step-page-long'
  | 'step-page-scrolls'
  | 'step-page-side'
  | 'step-page-list'
  | 'scroll-page'
  | 'app-scroller'
  | 'step-form'
  | 'step-form-low'
  | 'step-form-intro'
  | 'step-form-links'
  | 'step-form-above'
  | 'step-form-button';

const SAMPLES: Record<SampleName, (moves: Moves) => ReactNode> = {
  'step-page-first': (moves) => (
    <div data-sample='step-page-first' className={OVERLAY}>
      <StepFrame
        {...frame(moves)}
        step='first'
        place={0}
        leave={{label: 'Catalogue', onLeave: moves.close}}
      >
        <StepPage ribbon='sweep' title='Add data'>
          <Row
            look='way'
            leading={LAND}
            title='Connect a bank'
            detail='New transactions arrive by themselves'
            onClick={() => moves.show('step-page-second')}
          />
        </StepPage>
      </StepFrame>
    </div>
  ),
  'step-page-setup': (moves) => (
    <div data-sample='step-page-setup' className={OVERLAY}>
      <StepFrame
        {...frame(moves)}
        step='setup'
        place={0}
        leave={{label: 'Catalogue', onLeave: moves.close}}
        skip={{label: 'Skip for now', onSkip: moves.close}}
      >
        <StepPage ribbon='sweep' isRibbonTall title='Your accounts in one place'>
          <Row
            look='way'
            leading={LAND}
            title='Connect a bank'
            detail='New transactions arrive by themselves'
            onClick={() => moves.show('step-page-second')}
          />
        </StepPage>
      </StepFrame>
    </div>
  ),
  'step-page-second': (moves) => (
    <div data-sample='step-page-second' className={OVERLAY}>
      <StepFrame {...second(moves)}>
        <StepPage kicker='Bank sync' title={TITLE} art={LAND} intro={INTRO} foot={<Foot />}>
          {POINTS}
        </StepPage>
      </StepFrame>
    </div>
  ),
  'step-page-busy': (moves) => (
    <div data-sample='step-page-busy' className={OVERLAY}>
      <StepFrame {...second(moves)} locked>
        <StepPage kicker='Bank sync' title={TITLE} art={LAND} intro={INTRO} foot={<Foot busy />}>
          {POINTS}
        </StepPage>
      </StepFrame>
    </div>
  ),
  'step-page-above': (moves) => (
    <div data-sample='step-page-above' className={OVERLAY}>
      <StepFrame {...second(moves)} above={DEMO_LINE}>
        <StepPage kicker='Bank sync' title={TITLE} art={LAND} intro={INTRO} foot={<Foot />}>
          {POINTS}
        </StepPage>
      </StepFrame>
    </div>
  ),
  'step-page-failed': (moves) => (
    <div data-sample='step-page-failed' className={OVERLAY}>
      <StepFrame {...second(moves)}>
        <StepPage
          kicker='Bank sync'
          title={TITLE}
          art={LAND}
          intro={INTRO}
          foot={
            <Foot failed>
              <FailingLine failure={{text: FAILED, room: [FAILED]}}>
                You can stop at any time.
              </FailingLine>
            </Foot>
          }
        >
          <StepPoint icon={<CalendarClock />} title='Access ends by itself'>
            Your bank sets the date.
          </StepPoint>
        </StepPage>
      </StepFrame>
    </div>
  ),
  'step-page-roomy': (moves) => (
    <div data-sample='step-page-roomy' className={OVERLAY}>
      <StepFrame {...second(moves)}>
        <StepPage
          kicker='Bank sync'
          title={TITLE}
          art={LAND}
          intro={INTRO}
          room={[{title: LONG_NAME, intro: 'New transactions arrive by themselves.'}]}
          foot={<Foot />}
        >
          {POINTS}
        </StepPage>
      </StepFrame>
    </div>
  ),
  'step-page-holds-foot': (moves) => (
    <div data-sample='step-page-holds-foot' className={OVERLAY}>
      <StepFrame {...second(moves)}>
        <StepPage
          holdsFoot
          kicker='Bank sync'
          title={TITLE}
          art={LAND}
          intro={INTRO}
          foot={<Foot />}
        >
          {POINTS}
        </StepPage>
      </StepFrame>
    </div>
  ),
  'step-page-long': (moves) => (
    <div data-sample='step-page-long' className={OVERLAY}>
      <StepFrame {...second(moves)}>
        <StepPage
          kicker='Bank sync'
          title={LONG_TITLE}
          art={LAND}
          intro={INTRO}
          foot={<Foot name={`${LONG_NAME} ${UNBROKEN}`} />}
        >
          {POINTS}
        </StepPage>
      </StepFrame>
    </div>
  ),
  'step-page-scrolls': (moves) => (
    <div data-sample='step-page-scrolls' className={OVERLAY}>
      <StepFrame {...second(moves)}>
        <StepPage
          kicker='Bank sync'
          title={TITLE}
          art={LAND}
          intro='Your answer helps decide which banks and files Wisp reads next.'
          foot={<Foot />}
        >
          {Array.from({length: 12}, (_, index) => (
            <StepPoint key={index} icon={<CalendarClock />} title={`Example point ${index + 1}`}>
              Your bank sets the date.
            </StepPoint>
          ))}
        </StepPage>
      </StepFrame>
    </div>
  ),
  'step-page-side': (moves) => (
    <div data-sample='step-page-side' className={OVERLAY}>
      <StepFrame {...second(moves)}>
        <StepPage
          kicker='Statements'
          title='Get your file from Example Bank'
          art={LAND}
          side={
            <DropArea
              title='Choose files'
              hint='Drop here or browse'
              over={false}
              onClick={nothing}
            />
          }
        >
          <NumberedSteps label='How to get the file' steps={STEPS} />
        </StepPage>
      </StepFrame>
    </div>
  ),
  'step-page-list': (moves) => (
    <div data-sample='step-page-list' className={OVERLAY}>
      <StepFrame {...second(moves)}>
        <StepPage kicker='Statements' title='Find your bank'>
          <SearchList
            leadsOn
            label='Search many banks'
            value={null}
            onValueChange={nothing}
            what='bank'
            ownScroll={{}}
            items={Array.from({length: 40}, (_, index) => ({
              value: `${index}`,
              label: `Example Bank ${index + 1}`,
            }))}
          />
        </StepPage>
      </StepFrame>
    </div>
  ),
  'scroll-page': ({close}) => (
    <div data-sample='scroll-page' className={OVERLAY}>
      <ScrollArea isPage label='Sample page' className='h-dvh'>
        <div className='p-6 font-text'>
          <Button variant='soft' onClick={close}>
            Close
          </Button>
          <p className='py-3'>{LONG_NAME.repeat(80)}</p>
        </div>
      </ScrollArea>
    </div>
  ),
  'app-scroller': ({close}) => (
    <div data-sample='app-scroller' className={`${OVERLAY} flex flex-col`}>
      <AppScroller>
        <div className='p-6 font-text'>
          <Button variant='soft' onClick={close}>
            Close
          </Button>
          <p className='py-3'>{LONG_NAME.repeat(240)}</p>
        </div>
      </AppScroller>
    </div>
  ),
  'step-form': ({close}) => (
    <div data-sample='step-form' className={`${OVERLAY} overflow-auto`}>
      <StepSheet top={<FormTop onClose={close} />}>
        <StepPage arrives ribbon='edge' title='Create your account'>
          <StepForm message={null} action={<Button>Create account</Button>}>
            {FIELDS}
          </StepForm>
          <StepLinks
            note={
              <StepNote>
                <StepPhrase>
                  By signing up, you agree to the <InlineLink to='/terms'>Terms</InlineLink>
                </StepPhrase>{' '}
                <StepPhrase>
                  and have read the <InlineLink to='/privacy'>Privacy notice</InlineLink>.
                </StepPhrase>
              </StepNote>
            }
          >
            {OTHER_WAY}
          </StepLinks>
        </StepPage>
      </StepSheet>
    </div>
  ),
  'step-form-low': ({close}) => (
    <div data-sample='step-form-low' className={`${OVERLAY} overflow-auto`}>
      <StepSheet top={<FormTop onClose={close} />}>
        <StepPage hidesRibbon ribbon='edge' title='Create your account'>
          <StepForm message={null} action={<Button>Create account</Button>}>
            {FIELDS}
          </StepForm>
          <StepLinks keepsNoteRoom>{OTHER_WAY}</StepLinks>
        </StepPage>
      </StepSheet>
    </div>
  ),
  'step-form-intro': ({close}) => (
    <div data-sample='step-form-intro' className={`${OVERLAY} overflow-auto`}>
      <StepSheet top={<FormTop onClose={close} />}>
        <StepPage opensVisit ribbon='room' title='Check your email' intro={LONG_INTRO}>
          <StepForm
            messageId='step-form-problem'
            message={{kind: 'failure', text: "Couldn't save it. Try again."}}
            action={<Button>Create account</Button>}
          >
            {FIELDS}
          </StepForm>
          <StepLinks>{OTHER_WAY}</StepLinks>
        </StepPage>
      </StepSheet>
    </div>
  ),
  'step-form-links': ({close}) => (
    <div data-sample='step-form-links' className={`${OVERLAY} overflow-auto`}>
      <StepSheet top={<FormTop onClose={close} />}>
        <StepPage ribbon='room' title='Check your email' intro={LONG_INTRO}>
          <StepLinks message={{kind: 'failure', text: "Couldn't send it. Try again."}}>
            <Button variant='text'>Resend email</Button>
            <TextLink to='/login'>Use a different email</TextLink>
            {OTHER_WAY}
          </StepLinks>
        </StepPage>
      </StepSheet>
    </div>
  ),
  'step-form-above': ({close}) => (
    <div data-sample='step-form-above' className={`${OVERLAY} overflow-auto`}>
      <StepSheet above={DEMO_LINE} top={<FormTop onClose={close} />}>
        <StepPage ribbon='room' title='Your password was changed'>
          <Button>Log in</Button>
        </StepPage>
      </StepSheet>
    </div>
  ),
  'step-form-button': ({close}) => (
    <div data-sample='step-form-button' className={`${OVERLAY} overflow-auto`}>
      <StepSheet top={<FormTop onClose={close} />}>
        <StepPage ribbon='room' title='Your password was changed'>
          <Button>Log in</Button>
          <StepLinks>{OTHER_WAY}</StepLinks>
        </StepPage>
      </StepSheet>
    </div>
  ),
};

type Openers = readonly [opens: SampleName, words: string][];

const PAGE_OPENERS: Openers = [
  ['step-page-first', 'First step, then the next'],
  ['step-page-setup', 'First step for a new owner'],
  ['step-page-busy', 'On its way: Back and Close wait'],
  ['step-page-above', "A line above Back, here the demo's"],
  ['step-page-failed', 'Failed in place'],
  ['step-page-roomy', 'Room kept for a longer title'],
  ['step-page-holds-foot', 'The way on stays while content arrives'],
  ['step-page-long', 'A long name'],
  ['step-page-scrolls', 'Longer than the window: the button stays, the rest fades under it'],
  ['step-page-side', 'Something to do under the title'],
  ['step-page-list', 'A long list that scrolls by itself from 1000 px'],
  ['scroll-page', 'A page that scrolls as a whole'],
  ['app-scroller', 'A page in the app, its bar always in view'],
];
const FORM_OPENERS: Openers = [
  ['step-form', 'A ribbon, a form and a note'],
  ['step-form-low', 'The ribbon gives way above the keyboard'],
  ['step-form-intro', 'An intro and a form that failed'],
  ['step-form-links', 'An intro and links alone, one of them failed'],
  ['step-form-above', 'A line above the bar'],
  ['step-form-button', 'A button first, level with the title, whose words fit one line'],
];

function WholePages({openers}: {openers: Openers}) {
  const [shown, setShown] = useState<{sample: SampleName; opener: HTMLElement} | null>(null);
  const show = (sample: SampleName) => setShown((now) => now && {...now, sample});
  const close = () => {
    setShown(null);
    shown?.opener.focus();
  };
  useEscape(close);
  return (
    <div className='flex flex-wrap gap-2.5'>
      {openers.map(([opens, words]) => (
        <Button
          key={opens}
          variant='soft'
          data-sample={`${opens}-open`}
          onClick={({currentTarget}) => setShown({sample: opens, opener: currentTarget})}
        >
          {words}
        </Button>
      ))}
      {shown && SAMPLES[shown.sample]({show, close})}
    </div>
  );
}

function Ribbons() {
  return (
    <Specimens>
      {(['sweep', 'edge'] as const).map((look) => (
        <Specimen key={look} state={look === 'sweep' ? 'Opens a page of steps' : 'Along an edge'}>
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

const CONNECT_A_BANK = {
  title: 'Connect a bank',
  detail: 'New transactions arrive by themselves',
};

function Ways() {
  return (
    <Specimens>
      <Specimen state='Ways to start'>
        <div data-sample='row-way'>
          <Row look='way' leading={LAND} {...CONNECT_A_BANK} onClick={nothing} />
          <Row
            look='way'
            leading={FILE}
            title='Add a statement'
            detail='Use a file from your bank'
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
            <WayBone {...CONNECT_A_BANK} />
          </div>
        </div>
      </Specimen>
      <Specimen state='The room of a list that fills a page, while it loads'>
        <div data-sample='list-room'>
          <ListRoom label='Sample banks' startsOverWith='NL' placeRef={LIST_PLACE}>
            <ChoiceBones leadsOn label='Loading sample banks…' count={3} />
          </ListRoom>
        </div>
      </Specimen>
      <Specimen state='A list whose choices lead on, with a note at the end'>
        <div data-sample='search-list-leads-on'>
          <SearchList
            leadsOn
            label='Search sample banks'
            value={null}
            onValueChange={nothing}
            what='bank'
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

const ADDED_TYPES = Array.from({length: 12}, (_, index) => ({
  id: `added-${index}`,
  bankName: index === 1 ? LONG_NAME : `Example Bank ${index + 1}`,
  createdAt: '2026-10-01T09:00:00.000Z',
}));

const ROWS_HINT = `These are the first rows of ${LONG_NAME}, as they would be imported.`;

function FileParts() {
  return (
    <Specimens>
      <Specimen state='A place to drop files, and with files over it'>
        <div className='grid gap-4'>
          <div data-sample='drop-area'>
            <DropArea
              title='Choose files'
              hint='Drop here or browse'
              over={false}
              onClick={nothing}
            />
          </div>
          <div data-sample='drop-area-over'>
            <DropArea over title='Choose files' hint='Drop here or browse' onClick={nothing} />
          </div>
          <div data-sample='drop-area-focus'>
            <DropArea data-force='focus' title='Choose files' over={false} onClick={nothing} />
          </div>
          <div data-sample='drop-area-hover'>
            <DropArea data-force='hover' title='Choose files' over={false} onClick={nothing} />
          </div>
          <div data-sample='drop-area-press'>
            <DropArea
              data-force='press'
              title='Choose files'
              hint='Drop here or browse'
              over={false}
              onClick={nothing}
            />
          </div>
          <div data-sample='drop-area-long'>
            <DropArea
              busy
              title={UNBROKEN}
              hint='Reading your file…'
              over={false}
              onClick={nothing}
            />
          </div>
          <div data-sample='drop-area-busy'>
            <DropArea
              busy
              title='statement.csv'
              hint='Reading your file…'
              over={false}
              onClick={nothing}
            />
          </div>
        </div>
      </Specimen>
      <Specimen state='Counts beside each other, and four of them'>
        <div className='grid gap-4'>
          <div data-sample='count-strip'>
            <CountStrip
              counts={[
                {label: 'New', count: 28},
                {label: 'Already in Wisp', count: 1063},
                {label: 'Possible duplicates', count: 5},
              ]}
            />
          </div>
          <div data-sample='count-strip-four'>
            <CountStrip
              counts={[
                {label: 'New', count: 1_234_567},
                {label: 'Already in Wisp', count: 63},
                {label: 'Possible duplicates', count: 5},
                {label: 'Not sent by your bank', count: 3},
              ]}
            />
          </div>
        </div>
      </Specimen>
      <Specimen state='What came of a file, in the same place'>
        <div className='grid gap-4'>
          <div data-sample='step-panel'>
            <StepPanel
              tone='action'
              icon={<FileCheck />}
              title='Chosen file'
              actions={<Button>Import</Button>}
            >
              statement.csv
            </StepPanel>
          </div>
          <div data-sample='step-panel-failed'>
            <StepPanel
              failed
              icon={<CloudOff />}
              tone='negative'
              title="Couldn't import this file"
              detail='statement.csv'
              actions={<Button>Try again</Button>}
            >
              The connection was lost. Try again in a moment.
            </StepPanel>
          </div>
          <div data-sample='step-panel-waiting'>
            <StepPanel
              failed
              icon={<CloudOff />}
              tone='negative'
              title="Couldn't import this file"
              waiting={{title: 'Reading your file…', detail: 'other-statement.csv'}}
              actions={
                <Button busy busyLabel='Reading your file…'>
                  Choose another file
                </Button>
              }
            >
              The connection was lost. Try again in a moment.
            </StepPanel>
          </div>
          <div data-sample='step-panel-over'>
            <StepPanel
              over
              icon={<FileX />}
              tone='negative'
              title={LONG_NAME}
              detail={UNBROKEN}
              actions={<Button>Choose another file</Button>}
            >
              {UNBROKEN}
            </StepPanel>
          </div>
        </div>
      </Specimen>
      <Specimen state='File types added by you, 12 of them'>
        <div data-sample='added-types' className='font-text text-copy text-ink-soft'>
          <YourLayouts layouts={ADDED_TYPES} emptied={{current: null}} />
        </div>
      </Specimen>
      <Specimen state='Steps to follow elsewhere, and a hint'>
        <div data-sample='numbered-steps'>
          <NumberedSteps label='Sample steps' steps={STEPS} />
        </div>
        <div data-sample='step-hint'>
          <StepHint icon={<Info aria-hidden />}>
            If you open the file in Excel, don&apos;t save it. Excel can change the dates.
          </StepHint>
        </div>
        <div data-sample='step-action'>
          <StepAction
            message={{kind: 'failure', text: "Couldn't read the file. Try again."}}
            room={[]}
          >
            <Button>Show the rows</Button>
          </StepAction>
        </div>
        <div data-sample='step-action-room'>
          <StepAction message={null} room={[LONG_FAILURE]}>
            <Button>Import 3 transactions</Button>
          </StepAction>
        </div>
        <div data-sample='step-hint-working'>
          <StepHint working>Reading the file…</StepHint>
        </div>
        <div data-sample='step-hint-plain'>
          <StepHint>{ROWS_HINT}</StepHint>
        </div>
        <div data-sample='step-hint-room'>
          <StepHint working keepsRoomFor={ROWS_HINT}>
            Reading the file…
          </StepHint>
        </div>
      </Specimen>
      <Specimen state='Steps in a reading page, in the size of its text'>
        <div data-sample='numbered-steps-reading' className='text-choice'>
          <NumberedSteps look='reading' label='Sample steps to read' steps={STEPS} />
        </div>
      </Specimen>
      <Specimen state='A single step'>
        <div data-sample='numbered-steps-single'>
          <NumberedSteps label='Sample step' steps={STEPS.slice(0, 1)} />
        </div>
      </Specimen>
      <Specimen state='Steps with something to do in them'>
        <div data-sample='numbered-steps-bodies'>
          <NumberedSteps
            label='Sample steps with bodies'
            steps={[
              {
                id: 'create',
                title: 'Create an access token',
                body: <Button variant='text'>Create token</Button>,
              },
              {
                id: 'add',
                title: LONG_NAME,
                body: <CodeBlock label='Server URL' code={`https://example.com/${UNBROKEN}`} />,
              },
            ]}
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
        <WholePages openers={PAGE_OPENERS} />
      </Chapter>
      <Chapter id='step-forms' title='Page with a form'>
        <WholePages openers={FORM_OPENERS} />
      </Chapter>
      <Chapter id='ribbons' title='Ribbon'>
        <Ribbons />
      </Chapter>
      <Chapter id='ways' title='Ways to start'>
        <Ways />
      </Chapter>
      <Chapter id='file-steps' title='Getting a file'>
        <FileParts />
      </Chapter>
    </>
  );
}
