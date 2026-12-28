import {ChartRoom} from '@/components/charts/plot-frame';
import {Button} from '@/components/core/button';
import {MarkBone} from '@/components/core/mark';
import {PageTitle} from '@/components/core/page-title';
import {TotalBone} from '@/components/core/total';
import {BandMessage} from '@/components/shared/band-message';
import {GroupBones} from '@/components/shared/group-bones';
import {LoneMessage} from '@/components/shared/lone-message';
import {Outline} from '@/components/shared/outline';
import {WaitingMessage, WaitingPage} from '@/components/shared/waiting-message';
import {ReportNotes} from '@/features/banking/components/report-notes';

import {Chapter, LONG_NAME, Specimen, Specimens} from './parts';

const DATES = ['1 Dec', '11 Dec', '21 Dec', '31 Dec'].map((label) => ({key: label, label}));

const WITHOUT_DATA = ['first', 'second'];
const NAMES: Record<string, string> = {
  first: 'Example Savings',
  second: LONG_NAME,
};

function ExamplePage() {
  return (
    <div className='flex flex-col gap-4'>
      <h3 className='font-display text-heading text-ink'>Spending</h3>
      <TotalBone />
      <ChartRoom loadingIn='EUR' dates={DATES} />
      <GroupBones counts={[2]} />
      <MarkBone size='identity' />
    </div>
  );
}

export function Outlines() {
  return (
    <Chapter id='outlines' title='A page before its data'>
      <Specimens>
        <Specimen state='Nothing yet'>
          <WaitingPage name='Example'>
            <div data-sample='message-alone'>
              <PageTitle as='h2'>Example</PageTitle>
              <LoneMessage>
                <BandMessage
                  title='No data yet'
                  after={<Button width='content'>Add a statement</Button>}
                >
                  Add a statement file from your bank.
                </BandMessage>
              </LoneMessage>
            </div>
          </WaitingPage>
        </Specimen>
        <Specimen state='On its way'>
          <WaitingPage name='Example'>
            <div data-sample='outline-sweep' className='flex flex-col gap-8'>
              <WaitingMessage title='Example Bank is sending your transactions'>
                This page updates as soon as they arrive, usually within a few minutes.
              </WaitingMessage>
              <Outline>
                <ExamplePage />
              </Outline>
            </div>
          </WaitingPage>
        </Specimen>
        <Specimen state='Only the totals wait'>
          <WaitingPage name='Example'>
            <div data-sample='outline-totals' data-sweeps className='flex flex-col gap-8'>
              <WaitingMessage title='Recalculating totals in EUR'>
                Converting amounts, which can take a minute.
              </WaitingMessage>
              <h3 className='font-display text-heading text-ink'>Spending</h3>
              <TotalBone />
            </div>
          </WaitingPage>
        </Specimen>
        <Specimen state='Later than expected'>
          <WaitingPage name='Example'>
            <WaitingMessage isLate title='No transactions from Example Bank yet'>
              Automatic sync is rate-limited. It retries on its own.
            </WaitingMessage>
          </WaitingPage>
        </Specimen>
        <Specimen state='A line that opens a list'>
          <div data-sample='no-data-line'>
            <ReportNotes
              shown={{
                chosen: undefined,
                through: null,
                behind: [],
                others: [],
                outOfDate: WITHOUT_DATA.map((bankAccountId) => ({
                  bankAccountId,
                  coveredThrough: null,
                })),
              }}
              reachable={[]}
              names={(id) => NAMES[id]}
              onLeaveOut={() => undefined}
              showAll={{to: '.'}}
              onShowAll={() => undefined}
            />
          </div>
        </Specimen>
      </Specimens>
    </Chapter>
  );
}
