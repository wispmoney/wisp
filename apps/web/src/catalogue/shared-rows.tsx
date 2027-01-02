import {
  ArrowUpRight,
  Bell,
  Check,
  ChevronRight,
  CircleSlash2,
  CloudOff,
  FileQuestion,
  Inbox,
  Landmark,
  Link2Off,
  Plus,
  ScanFace,
  Shapes,
  ShoppingBasket,
  ShoppingCart,
  TriangleAlert,
} from 'lucide-react';
import {type ComponentProps, Fragment, type ReactNode, useId, useState} from 'react';

import {EmptyChart} from '@/components/charts/empty-chart';
import {Button, ButtonLink, InlineAnchor, InlineLink} from '@/components/core/button';
import {DemoStripFrame, DemoStripLook} from '@/components/core/demo-strip-look';
import {EmptyText, EmptyTextRoom} from '@/components/core/empty-text';
import {FactsList} from '@/components/core/facts-list';
import {FailedLineRoom, FailedLoad, FailedLoadRoom} from '@/components/core/failed-load';
import {RowField} from '@/components/core/field';
import {Figure, FigureRoom} from '@/components/core/figure';
import {FittingText} from '@/components/core/fitting-text';
import {Fold, FoldBones, FoldStep, StaticFold} from '@/components/core/fold';
import {FullPageMessage} from '@/components/core/full-page-message';
import {
  Identity,
  IdentityBones,
  MarkRoom,
  SteadyIdentity,
  SteadyIdentityBones,
} from '@/components/core/identity';
import {WordBone} from '@/components/core/line-bone';
import {Mark} from '@/components/core/mark';
import {NoMatches} from '@/components/core/no-matches';
import {
  PropertyControl,
  PropertyGroup,
  PropertyRow,
  SteadyPropertyRow,
} from '@/components/core/property-row';
import {Row, RowLine, RowLink} from '@/components/core/row';
import {RowIcon} from '@/components/core/row-icon';
import {RowList} from '@/components/core/row-list';
import {Select} from '@/components/core/select';
import {StateBlock} from '@/components/core/state-block';
import {StateLine} from '@/components/core/state-line';
import {Switch, SwitchRoom} from '@/components/core/switch';
import {TaskRow} from '@/components/core/task-row';
import {BandMessage} from '@/components/shared/band-message';
import {SpendingRow} from '@/features/banking/components/spending-row';
import {TagLabel} from '@/features/banking/components/tag-label';
import {noDataYet} from '@/features/banking/utils/awaited-banks';
import {cn} from '@/utils/cn';
import {offlineReason} from '@/utils/offline-reason';
import {HttpError, NetworkError} from '@/utils/request-errors';

import {Chapter, ForcedWithin, LONG_NAME, Specimen, Specimens, UNBROKEN} from './parts';

const nothing = () => undefined;
const waits = () => new Promise((resolve) => setTimeout(resolve, 1000));
const BASKET = <Mark icon={<ShoppingBasket />} />;
const OUT_OF_REACH = new NetworkError();
const REFUSED = new HttpError(500, 'Unavailable');
const shownTheme = () => new URLSearchParams(location.search).get('theme') ?? 'light';
const OFFLINE = {error: null, retry: waits};

const USES = [
  {value: 'date', label: 'Date'},
  {value: 'name', label: 'Name'},
];

function DetailedRows() {
  const id = useId();
  const [use, setUse] = useState<string | null>(null);
  const choice = {value: use, options: USES, onValueChange: setUse};
  return (
    <>
      <PropertyControl
        data-sample='property-detail'
        label='Booking date'
        detail='02.03.2026'
        controlId={id}
        control={<Select id={id} label='Booking date' {...choice} />}
      />
      <PropertyControl
        data-sample='property-detail-long'
        label={LONG_NAME}
        detail={UNBROKEN}
        controlId={`${id}-long`}
        control={<Select id={`${id}-long`} label={LONG_NAME} {...choice} />}
      />
    </>
  );
}

function NameRow() {
  const [name, setName] = useState('Example Person');
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const id = useId();
  return (
    <PropertyControl
      data-sample='property-field'
      label='Name'
      controlId={id}
      saveState={state}
      control={
        <>
          <RowField id={id} value={name} onChange={(event) => setName(event.target.value)} />
          <Button
            variant='text'
            bleeds='end'
            data-sample='property-save'
            onClick={() => {
              setState('saving');
              setTimeout(() => setState('saved'), 600);
            }}
          >
            Save
          </Button>
        </>
      }
    />
  );
}

function FieldRow({label, ...props}: {label: string} & ComponentProps<typeof RowField>) {
  const id = useId();
  return <PropertyControl label={label} controlId={id} control={<RowField id={id} {...props} />} />;
}

function PropertyRows() {
  return (
    <Specimens>
      <Specimen state='Facts, rows to press, a field and an action'>
        <PropertyGroup
          data-sample='property-group'
          title='Account'
          detail='What Wisp knows about this account.'
          action={<Button variant='text'>Edit</Button>}
        >
          <PropertyRow data-sample='property-fact' label='Account type' value='Current account' />
          <PropertyRow
            data-sample='property-editable'
            label='Category'
            mark={<Mark size='cell' icon={<ShoppingBasket />} />}
            value='Groceries'
            onClick={nothing}
          />
          <PropertyRow
            data-sample='property-icon'
            label='In totals'
            mark={<CircleSlash2 aria-hidden className='size-4 shrink-0 icon-stroke' />}
            markSize='icon'
            value='Left out'
            onClick={nothing}
          />
          <PropertyRow
            data-sample='property-one-line'
            label='Note'
            value={LONG_NAME}
            oneLine
            onClick={nothing}
          />
          <PropertyRow
            data-sample='property-action'
            label='Password'
            value='Set'
            action={
              <Button variant='text' aria-label='Change password'>
                Change
              </Button>
            }
          />
          <NameRow />
        </PropertyGroup>
      </Specimen>
      <Specimen state='Its heading stays in view while a long group scrolls'>
        <PropertyGroup pinned title='Logged-in devices' data-sample='property-group-pinned'>
          <PropertyRow label='Phone' value='Active now' />
        </PropertyGroup>
      </Specimen>
      <Specimen state='Keeps the room of an action that may not come'>
        <PropertyGroup
          title='Logged-in devices'
          data-sample='property-group-action-room'
          showsAction={false}
          action={<Button variant='text'>Log out other devices</Button>}
        >
          <PropertyRow label='Phone' value='Active now' />
        </PropertyGroup>
      </Specimen>
      <Specimen state='A fact that keeps the height of its longest value while it loads'>
        <PropertyGroup>
          <div data-sample='property-steady'>
            <SteadyPropertyRow label='How often' value='About weekly' longest='About 3× a month' />
          </div>
          <div data-sample='property-steady-loading'>
            <SteadyPropertyRow loading label='How often' longest='About 3× a month' />
          </div>
        </PropertyGroup>
      </Specimen>
      <Specimen state='Label with a line under it; pressing either opens the choice'>
        <div className='@container/rows'>
          <PropertyGroup ruled={false} data-sample='property-group-unruled'>
            <DetailedRows />
          </PropertyGroup>
        </div>
      </Specimen>
      <Specimen state='Hover, focus, pressed, waiting'>
        <PropertyGroup>
          {(['hover', 'focus', 'press'] as const).map((force) => (
            <PropertyRow
              key={force}
              data-sample={`property-${force}`}
              data-force={force === 'press' ? 'hover press' : force}
              label='Category'
              value='Groceries'
              onClick={nothing}
            />
          ))}
          <PropertyRow
            data-sample='property-busy'
            label='Undoing…'
            value='Groceries'
            busy
            onClick={nothing}
          />
        </PropertyGroup>
      </Specimen>
      <Specimen state='Field: empty, focus, disabled'>
        <PropertyGroup>
          <div data-sample='row-field-empty'>
            <FieldRow label='Nickname' placeholder='Add a nickname' />
          </div>
          <div data-sample='row-field-focus'>
            <FieldRow label='Focused name' data-force='focus' defaultValue='Example Person' />
          </div>
          <div data-sample='row-field-disabled'>
            <FieldRow label='Fixed name' disabled defaultValue='Example Person' />
          </div>
        </PropertyGroup>
      </Specimen>
      <Specimen state='Long text'>
        <PropertyGroup title={LONG_NAME}>
          <PropertyRow
            data-sample='property-action-wrapped'
            label={LONG_NAME}
            value='Set'
            action={<Button variant='text'>Replace</Button>}
          />
          <PropertyRow
            data-sample='property-wrapped'
            label='Account'
            value={LONG_NAME}
            onClick={nothing}
          />
          <PropertyRow data-sample='property-unbroken' label='Reference' value={UNBROKEN} />
          <PropertyRow
            labelWraps
            data-sample='property-label-wraps'
            label={<TagLabel wraps tag={{name: 'Example trip', color: 'blue'}} size='choice' />}
            value='12 transactions'
          />
          <PropertyRow
            labelWraps
            label={<TagLabel wraps tag={{name: LONG_NAME, color: 'blue'}} size='choice' />}
            value='12 transactions'
          />
          <PropertyRow label={LONG_NAME} value='−IDR 1,234,567,890.12' />
          <PropertyRow
            top
            data-sample='property-top'
            label='Address'
            value={
              <>
                Example Street 1
                <br />
                1000 AA Example City
              </>
            }
          />
        </PropertyGroup>
      </Specimen>
      <Specimen state='Loading, and a control below its label on phones'>
        <PropertyGroup>
          <PropertyRow data-sample='property-loading' loading label='Account type' />
          <PropertyControl
            data-sample='property-stacked'
            stacksOnPhone
            label='Theme'
            control={
              <>
                <Button variant='soft'>Light</Button>
                <Button variant='soft'>Dark</Button>
              </>
            }
          />
        </PropertyGroup>
      </Specimen>
      <Specimen state='Facts and folds'>
        <div data-sample='facts'>
          <FactsList
            facts={[
              ['Original description', 'EXAMPLE SHOP 4471'],
              ['Payment reference', UNBROKEN],
            ]}
          />
        </div>
        <div data-sample='fold'>
          <Fold title='Bank details'>
            <FactsList facts={[['Booking date', '18 Jun 2026']]} />
          </Fold>
        </div>
        <div data-sample='fold-open'>
          <Fold shown onShownChange={nothing} title='Payment details'>
            <FactsList facts={[['Booking date', '18 Jun 2026']]} />
          </Fold>
        </div>
        <div data-sample='fold-value'>
          <Fold title='Paid in June' value='€1,025.00'>
            <FactsList facts={[['Booking date', '18 Jun 2026']]} />
          </Fold>
        </div>
        <div data-sample='fold-static'>
          <StaticFold title='Bank details'>
            <FactsList facts={[['Booking date', '18 Jun 2026']]} />
          </StaticFold>
        </div>
        <div data-sample='fold-static-open'>
          <StaticFold open title='Payment details'>
            <FactsList facts={[['Booking date', '18 Jun 2026']]} />
          </StaticFold>
        </div>
        <div data-sample='fold-static-page'>
          <StaticFold size='page' title='Can I take my data with me?'>
            <FactsList facts={[['Booking date', '18 Jun 2026']]} />
          </StaticFold>
        </div>
        {(['details', 'page'] as const).map((size) => (
          <StaticFold key={size} size={size} title={LONG_NAME}>
            <FactsList facts={[['Booking date', '18 Jun 2026']]} />
          </StaticFold>
        ))}
        {(['hover', 'focus', 'press'] as const).map((force) => (
          <ForcedWithin
            key={force}
            data-sample={`fold-static-${force}`}
            parts='summary'
            force={force === 'press' ? 'hover press' : force}
          >
            <StaticFold title='Bank details'>
              <FactsList facts={[['Booking date', '18 Jun 2026']]} />
            </StaticFold>
          </ForcedWithin>
        ))}
        <div data-sample='fold-step'>
          <FoldStep title='Import history' onClick={nothing} />
        </div>
        <div data-sample='fold-step-value'>
          <FoldStep title='Import history' value='2 possible duplicates' onClick={nothing} />
        </div>
        <Fold title={LONG_NAME}>
          <FactsList facts={[['Booking date', '18 Jun 2026']]} />
        </Fold>
        {(['hover', 'focus', 'press'] as const).map((force) => (
          <ForcedWithin
            key={force}
            data-sample={`fold-${force}`}
            parts='button'
            force={force === 'press' ? 'hover press' : force}
          >
            <Fold title='Bank details'>
              <FactsList facts={[['Booking date', '18 Jun 2026']]} />
            </Fold>
          </ForcedWithin>
        ))}
        <div data-sample='fold-loading'>
          <FoldBones />
        </div>
        <div data-sample='fold-leading'>
          <Fold leading={<RowIcon icon={Landmark} />} title='Bank details'>
            <FactsList facts={[['Booking date', '18 Jun 2026']]} />
          </Fold>
        </div>
        <div data-sample='fold-leading-loading'>
          <FoldBones leading={<RowIcon icon={Landmark} />} />
        </div>
      </Specimen>
      <Specimen state='Header above the rows'>
        <div data-sample='identity'>
          <Identity
            kind={{icon: <ShoppingCart />, label: 'Card payment'}}
            mark={<Mark solid size='identity' icon={<ShoppingBasket />} />}
            title='Example Market'
            caption='18 Jun 2026 · Daily spending'
            amount={
              <Figure size='figure' longest={{text: '−€11.71'}}>
                −€11.71
              </Figure>
            }
          />
        </div>
        <Identity
          mark={<Mark solid size='identity' icon={<ShoppingBasket />} />}
          title={LONG_NAME}
          caption={UNBROKEN}
          amount={
            <Figure size='figure' longest={{text: '−IDR 1,234,567,890.12'}}>
              −IDR 1,234,567,890.12
            </Figure>
          }
        />
        {[
          'Cửa hàng tạp hoá Ẩm thực đường phố Hà Nội Ế ẩm Ổ bánh mì Ễ Ẫ Ổ Ế Ẩ',
          '示例超級市場國際機場航站樓便利商店旗艦店示例超級市場國際機場航站樓',
        ].map((title) => (
          <div key={title} data-sample='identity-cut'>
            <Identity
              mark={<Mark solid size='identity' icon={<ShoppingBasket />} />}
              title={title}
            />
          </div>
        ))}
        <div data-sample='identity-loading'>
          <IdentityBones />
        </div>
      </Specimen>
      <Specimen state='The room its mark takes'>
        <div data-sample='mark-room'>
          <MarkRoom>
            <Mark size='identity' icon={<ShoppingBasket />} />
          </MarkRoom>
        </div>
      </Specimen>
      <Specimen state='Header that keeps its height from step to step'>
        {(
          [
            ['steady', 'Example Market', '−€11.71'],
            ['steady-long', LONG_NAME, '−IDR 1,234,567,890.12'],
          ] as const
        ).map(([sample, title, amount]) => (
          <div key={sample} data-sample={sample}>
            <SteadyIdentity
              mark={<Mark solid size='identity' icon={<ShoppingBasket />} />}
              title={title}
              amount={
                <Figure size='figure' longest={{text: amount}}>
                  {amount}
                </Figure>
              }
            >
              <Button data-sample={`${sample}-line`} variant='text' height='line'>
                4 payments
              </Button>
            </SteadyIdentity>
          </div>
        ))}
        <div data-sample='steady-whole'>
          <SteadyIdentity
            wholeTitle
            mark={<Mark solid size='identity' icon={<ShoppingBasket />} />}
            title={LONG_NAME.repeat(3)}
            amount={
              <Figure size='figure' longest={{text: '−€11.71'}}>
                −€11.71
              </Figure>
            }
          >
            18 payments
          </SteadyIdentity>
        </div>
        <div data-sample='steady-loading'>
          <SteadyIdentityBones />
        </div>
      </Specimen>
      <Specimen state='The same header in a low window'>
        <div className='layer-view h-74' data-sample='steady-low'>
          <SteadyIdentity
            mark={<Mark solid size='identity' icon={<ShoppingBasket />} />}
            title={LONG_NAME}
            amount={
              <Figure size='figure' longest={{text: '−€11.71'}}>
                −€11.71
              </Figure>
            }
          >
            18 Jun 2026 · Daily spending
          </SteadyIdentity>
        </div>
      </Specimen>
    </Specimens>
  );
}

const linkRows = (titles: string[]) =>
  titles.map((title) => (
    <li key={title}>
      <RowLink to='/' leading={BASKET} title={title} detail='4 transactions' />
    </li>
  ));

function LinkRows() {
  return (
    <Specimens>
      <Specimen state='A row that adds one, above the ones there are'>
        <Row
          action
          data-sample='row-action'
          leading={<Plus aria-hidden className='-ml-0.75 size-soft-glyph shrink-0 icon-stroke' />}
          title='New tag'
        />
        <Row
          look='wrapped'
          icon={<ChevronRight />}
          data-sample='row-tag'
          title={<TagLabel size='choice' tag={{name: 'Example trip', color: 'teal'}} />}
          value='12'
        />
        <Row
          look='wrapped'
          icon={<ChevronRight />}
          title={<TagLabel size='choice' tag={{name: LONG_NAME, color: 'teal'}} />}
          value='12'
        />
      </Specimen>
      <Specimen state='Rows that open a page'>
        <RowLink
          data-sample='row-link'
          to='/'
          leading={BASKET}
          title='Example Shop'
          detail='Monthly · next on 18 Jul'
        />
        <div className='@container/rows'>
          <RowLink
            data-sample='row-link-line'
            className='[--lead-width:var(--spacing-date)]'
            to='/'
            look='list'
            lead='18 Jun'
            leading={BASKET}
            title='Example Shop'
            detail='Groceries'
            cells={[<span key='category'>Groceries</span>, <span key='account'>Example Bank</span>]}
            value='−€11.71'
          />
        </div>
        <RowLink
          data-sample='row-link-amount'
          to='/'
          leading={BASKET}
          title='Example Market'
          detail={
            <>
              <Shapes aria-hidden />
              Groceries · €84.20 this month
            </>
          }
          value='−€11.71'
        />
        <RowLink
          data-sample='row-link-attention'
          to='/'
          leading={<Mark icon={<TriangleAlert />} tone='var(--color-attention)' />}
          title='Reconnect Example Bank'
          detail='Its consent ends in 3 days.'
          attention
        />
        <RowLink
          data-sample='row-link-negative'
          to='/'
          leading={BASKET}
          title='Example Streaming costs more'
          icon={<ArrowUpRight />}
          iconTone='negative'
        />
        <RowLink
          data-sample='row-link-positive'
          to='/'
          leading={BASKET}
          title='Example Bank is connected'
          icon={<Check />}
          iconTone='positive'
        />
        <RowLink
          data-sample='row-link-incoming'
          to='/'
          title='Salary'
          value='+€2,826.01'
          incoming
        />
        <RowLink
          data-sample='row-link-quiet'
          to='/'
          title='Example Shop'
          icon={<Check />}
          iconTone='quiet'
        />
        <RowLink
          data-sample='row-link-list'
          look='list'
          to='/'
          leading={BASKET}
          title='Example Market'
          detail='Daily spending'
          value='−€11.71'
        />
        <RowLink
          data-sample='row-link-second'
          look='list'
          to='/'
          leading={BASKET}
          title='Example Market'
          detail='Daily spending'
          value='−$12.80'
          secondValue='−€11.71'
        />
      </Specimen>
      <Specimen state='Places to go: alone, open now, with a detail and long, and one that acts'>
        <RowLink
          data-sample='row-place'
          look='place'
          to='/help'
          leading={<Shapes aria-hidden />}
          title='Categories'
        />
        <RowLink
          data-sample='row-place-current'
          look='place'
          to='/'
          selected
          aria-current='page'
          leading={<Shapes aria-hidden />}
          title='Categories'
        />
        <RowLink
          data-sample='row-place-long'
          look='place'
          to='/help'
          leading={BASKET}
          title={LONG_NAME}
          detail={LONG_NAME}
        />
        <Row
          data-sample='row-place-action'
          look='place'
          leading={<Shapes aria-hidden />}
          title='Log out'
          icon={false}
          onClick={nothing}
        />
      </Specimen>
      <Specimen state='A second value that stays whole: in full, short, on a line of its own, with nothing beside it, and a row without one'>
        {(
          [
            ['row-link-difference', 'w-80', '37%', '€148.97 more'],
            ['row-link-difference-short', 'w-52', '37%', '€148.97 more'],
            ['row-link-difference-below', 'w-52', '37%', '€123,456,789.01 more'],
            ['row-link-difference-alone', 'w-80', undefined, '€148.97 more'],
          ] as const
        ).map(([sample, width, detail, difference]) => (
          <div key={sample} className={cn('@container/rows max-w-full', width)}>
            <RowLink
              data-sample={sample}
              look='list'
              to='/'
              leading={BASKET}
              title={LONG_NAME}
              keepsDetail
              detail={detail}
              value='€800.00'
              wholeSecondValue={
                <FittingText
                  keepsLast
                  texts={[{text: `${difference} than usual`}, {text: difference}]}
                />
              }
            />
          </div>
        ))}
        <div className='@container/rows w-80 max-w-full'>
          <RowLink
            data-sample='row-link-share'
            look='list'
            to='/'
            leading={BASKET}
            title={LONG_NAME}
            keepsDetail
            detail='37%'
            value='€800.00'
          />
        </div>
      </Specimen>
      <Specimen state='Open now, with hover, focus and pressed'>
        {(['rest', 'hover', 'focus', 'press'] as const).map((force) => (
          <RowLink
            key={force}
            data-sample={`row-link-selected-${force}`}
            data-force={force === 'press' ? 'hover press' : force}
            selected
            to='/'
            leading={BASKET}
            title='Example Shop'
            detail='Monthly · next on 18 Jul'
          />
        ))}
      </Specimen>
      <Specimen state='Hover, focus, pressed'>
        {(['hover', 'focus', 'press'] as const).map((force) => (
          <RowLink
            key={force}
            data-sample={`row-link-${force}`}
            data-force={force === 'press' ? 'hover press' : force}
            to='/'
            leading={BASKET}
            title='Example Shop'
          />
        ))}
      </Specimen>
      <Specimen state='Long text'>
        <RowLink
          data-sample='row-link-long'
          to='/'
          leading={BASKET}
          title={`${LONG_NAME} ${LONG_NAME} ${LONG_NAME}`}
          detail={UNBROKEN}
          value='−IDR 1,234,567,890.12'
        />
      </Specimen>
      <Specimen state='Under a line, and loading'>
        <RowLink
          data-sample='row-ruled'
          look='ruled'
          to='/'
          title='Recurring payment'
          detail='Monthly · Next expected 18 Jul 2026'
        />
        <Row
          data-sample='row-ruled-press'
          look='ruled'
          title='Merchant history'
          detail='All accounts'
          onClick={nothing}
        />
        <div data-sample='row-ruled-line'>
          <RowLine
            look='ruled'
            title='Recurring payment'
            detail={<WordBone words='Monthly · Next expected 18 Jul 2026' />}
          />
        </div>
        <div data-sample='row-ruled-line-failed'>
          <RowLine
            look='ruled'
            title='Recurring payment'
            detail='Monthly · Next expected 18 Jul 2026'
            over={
              <FailedLoad
                size='line'
                isInRow
                title="Couldn't load this recurring payment"
                failure={{error: REFUSED, retry: waits}}
              />
            }
          />
        </div>
      </Specimen>
      <div className='min-w-0 wide:col-span-2'>
        <Specimen state='Two columns where there is room'>
          <div data-sample='row-list'>
            <RowList label='Merchants' columns={2}>
              {linkRows(['Example Shop', 'Example Market', 'City Transit', LONG_NAME])}
            </RowList>
          </div>
        </Specimen>
        <Specimen state='One column'>
          <div data-sample='row-list-single'>
            <RowList label='Categories'>{linkRows(['Groceries', LONG_NAME])}</RowList>
          </div>
        </Specimen>
      </div>
      <Specimen state='A bill waiting for a bank'>
        <div data-sample='row-awaiting'>
          {[
            ['Example Bank'],
            ['Example Bank', 'Sample Bank'],
            ['A', 'B', 'C'],
            [LONG_NAME],
            [LONG_NAME, `${LONG_NAME} 2`],
          ].map((banks) => (
            <RowLink
              key={banks.join()}
              to='/'
              leading={BASKET}
              title='Example Water'
              detail={<FittingText texts={noDataYet(banks)} />}
              value='€24.00'
            />
          ))}
        </div>
      </Specimen>
      <Specimen state='Spending by category: usual, nothing yet, long'>
        <FigureRoom as='column' longest={{text: '€1,200.00'}} className='wide:w-1/2'>
          <div>
            {(
              [
                ['spending-row', 'Groceries', '€85.00', false],
                ['spending-row-quiet', 'Shopping', '€0.00', true],
                ['spending-row-long', LONG_NAME, '€1,200.00', false],
              ] as const
            ).map(([sample, label, amount, quiet]) => (
              <ul key={sample} data-sample={sample}>
                <SpendingRow
                  link={{to: '/'}}
                  opener={sample}
                  onClick={() => undefined}
                  mark={BASKET}
                  label={label}
                  amount={amount}
                  widestAmount='€1,200.00'
                  quiet={quiet}
                />
              </ul>
            ))}
          </div>
        </FigureRoom>
      </Specimen>
      <Specimen state='A late payment'>
        <div data-sample='row-late' className='wide:w-1/2'>
          <RowLink
            to='/'
            leading={BASKET}
            title='Example Energy'
            detail={<span className='text-attention'>Late</span>}
            value='€35.00'
          />
        </div>
      </Specimen>
      <Specimen state='Links in text and as a button'>
        <p className='font-text text-copy text-ink'>
          Add a statement, or{' '}
          <InlineLink data-sample='link-inline' to='/'>
            connect a bank
          </InlineLink>{' '}
          to see payments here.
        </p>
        <p className='pt-6 font-text text-copy text-ink'>
          Email{' '}
          <InlineAnchor data-sample='link-inline-address' href='mailto:user@example.com'>
            user@example.com
          </InlineAnchor>{' '}
          with questions.
        </p>
        <p className='pt-6 font-text text-meta text-ink-quiet'>
          Left over €120.00 ·{' '}
          <InlineLink data-sample='link-inline-note' look='note' to='/'>
            2 amounts not converted yet
          </InlineLink>
        </p>
        <div className='pt-6'>
          <ButtonLink data-sample='link-button' to='/'>
            Add data
          </ButtonLink>
        </div>
        <div className='flex justify-center pt-6'>
          <ButtonLink data-sample='link-button-content' width='content' to='/'>
            Back to Home
          </ButtonLink>
        </div>
        <div className='pt-6'>
          <ButtonLink
            data-sample='link-button-ink'
            tone='ink'
            width='content'
            trailingIcon={<ArrowUpRight />}
            to='/'
          >
            Sign up free
          </ButtonLink>
        </div>
        <div className='pt-6'>
          <ButtonLink data-sample='link-button-outlined' tone='outlined' width='content' to='/'>
            Try the demo
          </ButtonLink>
        </div>
        <div className='pt-6'>
          <ButtonLink
            data-sample='link-button-compact'
            tone='ink'
            width='content'
            size='compact'
            trailingIcon={<ArrowUpRight />}
            to='/'
          >
            Sign up free
          </ButtonLink>
        </div>
      </Specimen>
      <Specimen state='Links: hover, focus, pressed'>
        {(['hover', 'focus', 'press'] as const).map((force) => (
          <div key={force} className='pb-6'>
            <p className='pb-6 font-text text-copy text-ink'>
              Add a statement, or{' '}
              <InlineLink
                data-sample={`link-inline-${force}`}
                data-force={force === 'press' ? 'hover press' : force}
                to='/'
              >
                connect a bank
              </InlineLink>
            </p>
            <ButtonLink
              data-sample={`link-button-${force}`}
              data-force={force === 'press' ? 'hover press' : force}
              to='/'
            >
              Add data
            </ButtonLink>
            <div className='pt-6'>
              <ButtonLink
                data-sample={`link-button-ink-${force}`}
                data-force={force === 'press' ? 'hover press' : force}
                tone='ink'
                to='/'
              >
                Sign up free
              </ButtonLink>
            </div>
          </div>
        ))}
      </Specimen>
    </Specimens>
  );
}

function ReconnectDemo() {
  const [busy, setBusy] = useState(false);
  return (
    <TaskRow
      tone='negative'
      icon={<Link2Off />}
      title='Example Bank is disconnected'
      detail='Last updated on 12 Jun.'
      action={{
        label: 'Reconnect',
        press: {
          busy,
          busyLabel: 'Starting…',
          onClick: () => {
            setBusy(true);
            void waits().then(() => setBusy(false));
          },
        },
      }}
    />
  );
}

function TaskRows() {
  return (
    <Specimens>
      <Specimen state='Something went wrong, and not'>
        <div data-sample='task-urgent'>
          <div data-sample='task-reconnect'>
            <ReconnectDemo />
          </div>
        </div>
        <div data-sample='task-failed'>
          <TaskRow
            tone='negative'
            icon={<TriangleAlert />}
            title="Couldn't prepare your file"
            detail='Export your data again.'
          />
        </div>
        <div data-sample='task-neutral'>
          <TaskRow
            icon={<Shapes />}
            title='12 transactions have no category'
            action={{label: 'Categorize', link: {to: '/'}}}
          />
        </div>
        <div data-sample='task-wrapped' className='w-64 max-w-full'>
          <TaskRow
            icon={<Shapes />}
            title='1,284 uncategorized transactions'
            action={{label: 'Categorize', press: {}}}
          />
        </div>
        <div data-sample='task-close'>
          <TaskRow
            icon={<Bell />}
            title='Get a message when a payment changes'
            detail='You choose which ones.'
            action={{label: 'Set', press: {}}}
            onClose={nothing}
          />
        </div>
      </Specimen>
      <Specimen state='Long text'>
        <div data-sample='task-long'>
          <TaskRow
            tone='attention'
            icon={<Landmark />}
            title={LONG_NAME}
            detail={UNBROKEN}
            action={{label: 'Reconnect', press: {}}}
            onClose={nothing}
          />
        </div>
      </Specimen>
    </Specimens>
  );
}

function SwitchRowDemo() {
  const [on, setOn] = useState(true);
  return (
    <Switch
      data-sample='switch-row'
      mark={<Mark size='bank' icon={<Landmark />} />}
      label='Daily spending'
      detail={on ? 'Counts in totals' : 'Left out of totals'}
      checked={on}
      onCheckedChange={setOn}
      action={<Button variant='text'>Rename</Button>}
    />
  );
}

function SwitchRows() {
  return (
    <Specimens>
      <Specimen state='With a mark and an action'>
        <SwitchRowDemo />
      </Specimen>
      <Specimen state='Loading, saving, long text'>
        <Switch
          loading
          data-sample='switch-loading'
          mark={<Mark size='bank' icon={<ScanFace />} />}
          label='Unlock with a fingerprint'
          detail='Checking this device…'
        />
        <Switch
          data-sample='switch-saving'
          label='Weekly summary'
          detail='Sent on Monday'
          checked
          saving
          onCheckedChange={nothing}
        />
        <Switch
          data-sample='switch-why-off'
          label='Weekly summary'
          detail='Sent on Monday'
          checked
          whyOff='Offline · Connect to change this'
          onCheckedChange={nothing}
        />
        <Switch
          data-sample='switch-waiting'
          label='Include similar transactions'
          waitsFor='Looking for them'
          checked
          disabled
          onCheckedChange={nothing}
        />
        <Switch label={LONG_NAME} detail={UNBROKEN} checked onCheckedChange={nothing} />
      </Specimen>
      <Specimen state='Room held for the longest line'>
        <div className='w-44'>
          <Switch
            data-sample='switch-line-room'
            label='Weekly summary'
            detail='Sent on Monday'
            lineRoom='Offline · Connect to change this'
            checked
            onCheckedChange={nothing}
          />
        </div>
      </Specimen>
      <Specimen state='The room a switch needs, without the switch'>
        <div data-sample='switch-room' className='w-44'>
          <SwitchRoom label='Weekly summary' detail='Offline · Connect to change this' />
        </div>
      </Specimen>
    </Specimens>
  );
}

function RetryDemo({
  sample,
  children,
}: {
  sample: string;
  children: (failure: {error: unknown; retry: () => Promise<void>}) => ReactNode;
}) {
  const [tries, setTries] = useState(0);
  const [error, setError] = useState<unknown>(REFUSED);
  const retry = async () => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    setTries(tries + 1);
    setError(tries === 0 ? OUT_OF_REACH : null);
  };
  return (
    <section data-sample={sample} aria-label={sample}>
      {error ? children({error, retry}) : <Button variant='text'>See all</Button>}
    </section>
  );
}

function FailedLoads() {
  return (
    <Specimens>
      <Specimen state='One line'>
        <div data-sample='failed-line'>
          <FailedLoad
            size='line'
            title="Couldn't load your tags"
            failure={{error: REFUSED, retry: waits}}
          />
        </div>
      </Specimen>
      <Specimen state='One line in a form'>
        <div data-sample='failed-line-in-form'>
          <FailedLoad
            size='line'
            isInForm
            title="Couldn't load your tags"
            failure={{error: REFUSED, retry: waits}}
          />
        </div>
      </Specimen>
      <Specimen state='One line in a row'>
        <div data-sample='failed-line-in-row'>
          <FailedLoad
            size='line'
            isInRow
            title="Couldn't load the totals"
            failure={{error: REFUSED, retry: waits}}
          />
        </div>
      </Specimen>
      <Specimen state='In a header: usual, long title, trying again'>
        {(
          [
            ['failed-header', "Couldn't load your balance"],
            ['failed-header-long', `Couldn't load ${LONG_NAME}`],
          ] as const
        ).map(([sample, title]) => (
          <div key={sample} data-sample={sample} className='w-60'>
            <FailedLoad size='header' title={title} failure={{error: REFUSED, retry: waits}} />
          </div>
        ))}
      </Specimen>
      <Specimen state='The room a failed line needs, before it is known to fail'>
        <div data-sample='failed-line-room'>
          <FailedLineRoom title="Couldn't load the totals" />
        </div>
        <div data-sample='failed-load-room'>
          <FailedLoadRoom title="Couldn't load your imports" />
        </div>
      </Specimen>
      <Specimen state='In a section'>
        <div data-sample='failed-section'>
          <FailedLoad title="Couldn't load bank accounts" failure={{error: REFUSED, retry: waits}}>
            <Button variant='text'>Close</Button>
          </FailedLoad>
        </div>
      </Specimen>
      <Specimen state='In a panel, beside its close button'>
        <div data-sample='failed-beside-close'>
          <FailedLoad
            isBesideClose
            title="Couldn't load this payment"
            failure={{error: REFUSED, retry: waits}}
          />
        </div>
      </Specimen>
      <Specimen state='A whole page'>
        <div data-sample='failed-page'>
          <FailedLoad
            size='page'
            title="Couldn't load transactions"
            failure={{error: OUT_OF_REACH, retry: waits}}
          >
            <Button variant='text'>Clear filters</Button>
          </FailedLoad>
        </div>
      </Specimen>
      <Specimen state='Offline'>
        <iframe
          title='Failed loads without a connection'
          src={`/catalogue.html?${new URLSearchParams({theme: shownTheme(), offline: ''})}`}
          className='h-112 w-full'
        />
      </Specimen>
      <Specimen state='Long text'>
        <FailedLoad title={UNBROKEN} failure={{error: REFUSED, retry: waits}} />
        <FailedLoad size='line' title={LONG_NAME} failure={{error: REFUSED, retry: waits}} />
      </Specimen>
      <Specimen state='Fails once more, then loads'>
        <RetryDemo sample='retry-line'>
          {(failure) => (
            <FailedLoad size='line' title="Couldn't load your tags" failure={failure} />
          )}
        </RetryDemo>
        <RetryDemo sample='retry-section'>
          {(failure) => <FailedLoad title="Couldn't load your balance" failure={failure} />}
        </RetryDemo>
        <RetryDemo sample='retry-page'>
          {(failure) => (
            <FailedLoad size='page' title="Couldn't load transactions" failure={failure} />
          )}
        </RetryDemo>
      </Specimen>
    </Specimens>
  );
}

function PageStates() {
  return (
    <Specimens>
      <Specimen state='A message on the page'>
        <div data-sample='page-message'>
          <BandMessage title='Your data is on its way'>
            {LONG_NAME} is sending your transactions. Home updates as soon as they arrive.
          </BandMessage>
        </div>
      </Specimen>
      <Specimen state='A period without data'>
        <div data-sample='empty-period'>
          <EmptyChart
            title='No data yet'
            detail='Your data ends on 19 December 2026.'
            step={<Button variant='text'>Show 14 – 20 Dec</Button>}
          />
        </div>
      </Specimen>
      <Specimen state='A period without data on a page without a chart'>
        <div data-sample='empty-period-no-chart'>
          <EmptyChart
            hasNoChart
            title='These days are missing'
            detail='Your bank or files gave Wisp no data for them.'
          />
        </div>
      </Specimen>
      <Specimen state='Words of an empty page and of an empty section'>
        <div data-sample='empty-page'>
          <EmptyText
            size='page'
            title='No data this far back'
            detail='Your data starts on 11 December 2025.'
          />
        </div>
        <div data-sample='empty-page-room'>
          <div aria-hidden className='invisible'>
            <EmptyTextRoom
              title='No data this far back'
              detail='Your data starts on 11 December 2025.'
              step='Show December 2025'
            />
          </div>
        </div>
        <div data-sample='empty-section'>
          <EmptyText
            size='section'
            title='No tagged spending in this period'
            detail='Open a transaction to tag it, or select several at once.'
            step={<Button variant='text'>Show transactions</Button>}
          />
        </div>
      </Specimen>
      <Specimen state='No matches, on a page and in a short list, for a short, long and very long search'>
        <div data-sample='no-matches-short'>
          <NoMatches
            size='page'
            searched={{query: 'dsadas'}}
            help='Try a merchant, note, date or exact amount.'
            step={
              <>
                <Button variant='text'>Clear search and filters</Button>
                <Button variant='text'>Search all dates</Button>
              </>
            }
          />
        </div>
        <div data-sample='no-matches-long'>
          <NoMatches
            size='page'
            searched={{query: LONG_NAME}}
            help='Try a merchant, note, date or exact amount.'
            step={
              <>
                <Button variant='text'>Clear search and filters</Button>
                <Button variant='text'>Search all dates</Button>
              </>
            }
          />
        </div>
        <div data-sample='no-matches-very-long'>
          <NoMatches
            size='page'
            searched={{query: UNBROKEN.repeat(8)}}
            help='Try a merchant, note, date or exact amount.'
            step={
              <>
                <Button variant='text'>Clear search and filters</Button>
                <Button variant='text'>Search all dates</Button>
              </>
            }
          />
        </div>
        <div data-sample='no-matches-list-short'>
          <NoMatches
            size='section'
            searched={{query: 'dsadas', what: 'category'}}
            help='Check the spelling, or try a shorter word.'
            onClear={() => undefined}
          />
        </div>
        <div data-sample='no-matches-list-long'>
          <NoMatches
            size='section'
            searched={{query: LONG_NAME, what: 'category'}}
            help='Check the spelling, or try a shorter word.'
            onClear={() => undefined}
          />
        </div>
        <div data-sample='no-matches-list-very-long'>
          <NoMatches
            size='section'
            searched={{query: UNBROKEN.repeat(8), what: 'category'}}
            help='Check the spelling, or try a shorter word.'
            onClear={() => undefined}
          />
        </div>
      </Specimen>
      <Specimen state='Nothing yet, with a filled action'>
        <div data-sample='empty-filled'>
          <StateBlock
            icon={<Inbox />}
            title='No transactions yet'
            detail='Add a statement to see them here.'
            action={
              <>
                <Button width='content'>Add a statement</Button>
                <Button variant='text'>Connect a bank</Button>
              </>
            }
          />
        </div>
      </Specimen>
      <Specimen state='A filled action that wraps in large text'>
        <div data-sample='empty-filled-long'>
          <StateBlock
            icon={<Inbox />}
            title='No transactions yet'
            action={<Button width='content'>Continue to Example Bank</Button>}
          />
        </div>
      </Specimen>
      <Specimen state='A whole page, with a small line'>
        <div data-sample='page-state'>
          <StateBlock
            icon={<FileQuestion />}
            title="This page doesn't exist"
            titleAs='h3'
            detail='Check the address, or go to Home.'
            note='/example'
            action={<Button width='content'>Go to Home</Button>}
          />
        </div>
      </Specimen>
      <Specimen state='The whole window'>
        <div data-sample='full-page'>
          <FullPageMessage
            title="This page doesn't exist"
            detail='Check the address, or go to Home.'
            note='/example'
            action={<Button width='content'>Go to Home</Button>}
          />
        </div>
      </Specimen>
      <Specimen state='In a section'>
        <div data-sample='section-state'>
          <StateBlock
            size='section'
            icon={<Inbox />}
            title='Nothing coming up'
            detail='Payments that repeat show here.'
            action={<Button variant='text'>See all</Button>}
          />
        </div>
      </Specimen>
      <Specimen state='Long text'>
        <StateBlock icon={<CloudOff />} title={UNBROKEN} detail={LONG_NAME} note={UNBROKEN} />
      </Specimen>
    </Specimens>
  );
}

const STATE_LINE_PLACES = [
  {place: 'bar', where: 'in the top bar', narrow: 'w-56'},
  {place: 'strip', where: "above a phone's title", narrow: 'w-72'},
] as const;

function StateLines() {
  return (
    <Specimens>
      {STATE_LINE_PLACES.map(({place, where, narrow}) => (
        <Fragment key={place}>
          <Specimen state={`Offline ${where}, with the time of the figures`}>
            <div data-sample={`state-line-${place}`}>
              <StateLine
                look='offline'
                place={place}
                parts={['updated 13:00', "Can't save changes"]}
              />
            </div>
          </Specimen>
          <Specimen state={`Offline ${where}, with nothing saved`}>
            <StateLine look='offline' place={place} parts={["Can't save changes"]} />
          </Specimen>
          <Specimen state={`A refresh failed on another day, ${where}`}>
            <div data-sample={`state-line-${place}-stale`}>
              <StateLine look='stale' place={place} parts={['from 12 Nov, 13:00']} />
            </div>
          </Specimen>
          <Specimen state={`Offline ${where}, with little room`}>
            <div data-sample={`state-line-${place}-narrow`} className={narrow}>
              <StateLine
                look='offline'
                place={place}
                parts={['updated 12 Nov, 13:00', "Can't save changes"]}
              />
            </div>
          </Specimen>
        </Fragment>
      ))}
      <Specimen state='The demo, above every page'>
        <div data-sample='demo-strip'>
          <DemoStripLook search={{ref: 'example-newsletter'}} onLeave={nothing} />
        </div>
      </Specimen>
      <Specimen state='Leaving the demo'>
        <div data-sample='demo-strip-busy'>
          <DemoStripLook isLeaving onLeave={nothing} />
        </div>
      </Specimen>
      <Specimen state='Leaving the demo failed'>
        <div data-sample='demo-strip-failed'>
          <DemoStripLook hasFailed onLeave={nothing} />
        </div>
      </Specimen>
      <Specimen state='The demo, offline'>
        <div data-sample='demo-strip-offline'>
          <DemoStripLook whyOff={offlineReason('leave')} onLeave={nothing} />
        </div>
      </Specimen>
      <Specimen state='The demo, with its link pressed and its button focused'>
        <DemoStripFrame data-sample='demo-strip-frame'>
          <InlineLink data-sample='link-bar-press' data-force='press' look='bar' to='/'>
            Sign up free
          </InlineLink>
          <Button data-sample='button-bar-focus' data-force='focus' variant='bar'>
            Leave demo
          </Button>
        </DemoStripFrame>
      </Specimen>
    </Specimens>
  );
}

export function OfflineFailedLoads() {
  return (
    <main className='min-h-dvh bg-paper px-1.5 text-copy text-ink'>
      <div data-sample='failed-offline-line'>
        <FailedLoad size='line' title="Couldn't load your tags" failure={OFFLINE} />
      </div>
      <div data-sample='failed-offline-section'>
        <FailedLoad title="Couldn't load bank accounts" failure={OFFLINE} />
      </div>
      <div data-sample='failed-offline-page'>
        <FailedLoad size='page' title="Couldn't load transactions" failure={OFFLINE} />
      </div>
    </main>
  );
}

export function SharedRows() {
  return (
    <>
      <Chapter id='property-rows' title='Facts and settings'>
        <PropertyRows />
      </Chapter>
      <Chapter id='link-rows' title='Rows that open a page'>
        <LinkRows />
      </Chapter>
      <Chapter id='task-rows' title='Tasks'>
        <TaskRows />
      </Chapter>
      <Chapter id='switch-rows' title='Rows with a switch'>
        <SwitchRows />
      </Chapter>
      <Chapter id='failed-loads' title='Failed loads'>
        <FailedLoads />
      </Chapter>
      <Chapter id='empty' title='Empty and page states'>
        <PageStates />
      </Chapter>
      <Chapter id='state-lines' title='Line for old figures'>
        <StateLines />
      </Chapter>
    </>
  );
}
