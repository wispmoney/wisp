import {
  ArrowDownUp,
  Bus,
  Copy,
  Download,
  Ellipsis,
  Film,
  HeartPulse,
  House,
  Inbox,
  Landmark,
  Plane,
  RotateCcw,
  ShoppingBag,
  ShoppingBasket,
  SlidersHorizontal,
  SquareCheck,
  Tag,
  Trash2,
  Utensils,
} from 'lucide-react';
import {type MouseEvent, useEffect, useState} from 'react';

import {Button} from '@/components/core/button';
import {Checkbox} from '@/components/core/checkbox';
import {Choice, ChoiceBones, ChoiceStep} from '@/components/core/choice';
import {DateRange, type DateRangeValue} from '@/components/core/date-range';
import {Dialog} from '@/components/core/dialog';
import {FailedLoad} from '@/components/core/failed-load';
import {DateField, SearchField, TextField} from '@/components/core/field';
import {IconButton} from '@/components/core/icon-button';
import {Layer} from '@/components/core/layer';
import {LayerStep} from '@/components/core/layer-step';
import {Mark} from '@/components/core/mark';
import {Menu, MenuGroup, MenuItem, MenuRadioGroup, MenuRadioItem} from '@/components/core/menu';
import {notice} from '@/components/core/notice';
import {Row} from '@/components/core/row';
import {type SearchItem, SearchList} from '@/components/core/search-list';
import {Select} from '@/components/core/select';
import {Switch} from '@/components/core/switch';
import {TabPanel, Tabs} from '@/components/core/tabs';
import {Tooltip} from '@/components/core/tooltip';
import {HttpError} from '@/utils/api';
import {PAGE_LOADED_AT} from '@/utils/saved-data';

import {Chapter, ForcedWithin, LONG_NAME, Specimen, Specimens, UNBROKEN} from './parts';

const TONES = [
  'var(--color-spending)',
  'var(--color-positive)',
  'var(--color-usual)',
  'var(--color-negative)',
] as const;

const CATEGORY_NAMES = [
  ['Eating out', Utensils],
  ['Entertainment', Film],
  ['Groceries', ShoppingBasket],
  ['Health and fitness', HeartPulse],
  ['Housing and utilities', House],
  ['Income', Inbox],
  ['Shopping', ShoppingBag],
  ['Transportation', Bus],
  ['Travel', Plane],
] as const;

const CATEGORIES: SearchItem[] = [
  ...CATEGORY_NAMES.map(([label, Icon], index) => ({
    value: label,
    label,
    mark: <Mark size='choice' tone={TONES[index % TONES.length]} icon={<Icon />} />,
  })),
  ...Array.from({length: 12}, (_, index) => ({
    value: `Example category ${index + 1}`,
    label: `Example category ${index + 1}`,
  })),
  {value: LONG_NAME, label: LONG_NAME},
  {value: UNBROKEN, label: UNBROKEN},
];

const FEW_CATEGORIES = [...CATEGORIES.slice(0, 5), ...CATEGORIES.slice(-2)];

const NO_MATCHES = 'No matching categories. Clear the search to see them all.';

const PERIODS = [
  {value: 'all', label: 'All time', from: '', to: ''},
  {value: 'june', label: 'June', from: '2026-06-01', to: '2026-06-30'},
  {value: 'may', label: 'May', from: '2026-05-01', to: '2026-05-31'},
  {value: 'last-30', label: 'Last 30 days', from: '2026-05-20', to: '2026-06-18'},
];

const SORTS = [
  {value: 'newest', label: 'Newest'},
  {value: 'oldest', label: 'Oldest'},
  {value: 'amount', label: 'Largest amount'},
];

const PAGE_LOAD = String(PAGE_LOADED_AT);

type HistorySteps = Record<string, {depth: number; load: string} | undefined>;

function useHistorySteps(key: string) {
  const [depth, setDepth] = useState(0);
  useEffect(() => {
    const back = (event: PopStateEvent) => {
      const entry = (event.state as HistorySteps | null)?.[key];
      setDepth(entry?.load === PAGE_LOAD ? entry.depth : 0);
    };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, [key]);
  const push = () => {
    const entry = {depth: depth + 1, load: PAGE_LOAD};
    history.pushState({...(history.state as HistorySteps), [key]: entry}, '');
    setDepth(depth + 1);
  };
  const pop = (steps = 1) => history.go(-steps);
  return {depth, push, pop};
}

function FiltersBody({step, onCategory}: {step: 1 | 2; onCategory: () => void}) {
  const [dates, setDates] = useState<DateRangeValue>({preset: 'all', from: '', to: ''});
  const [note, setNote] = useState('');
  const [categories, setCategories] = useState<string[]>([]);
  return (
    <>
      {step === 2 && (
        <SearchList
          multiple
          label='Find category'
          empty={NO_MATCHES}
          items={CATEGORIES}
          value={categories}
          onValueChange={setCategories}
        />
      )}
      <div hidden={step === 2} className='flex flex-col gap-3'>
        <DateRange presets={PERIODS} value={dates} onChange={setDates} />
        <TextField
          data-sample='filters-note'
          label='Note contains'
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
        <Choice data-sample='filters-category' checked={false} onClick={onCategory}>
          {categories.length ? `Category · ${categories.length} chosen` : 'Category · Any'}
        </Choice>
      </div>
    </>
  );
}

function FiltersDemo() {
  const {depth, push, pop} = useHistorySteps('filters');
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [resets, setResets] = useState(0);
  const open = (event: MouseEvent<HTMLButtonElement>) => {
    setOpener(event.currentTarget);
    push();
  };
  return (
    <>
      <Button data-sample='filters-open' variant='soft' icon={<SlidersHorizontal />} onClick={open}>
        Filters
      </Button>
      <Layer
        open={depth > 0}
        title={depth === 2 ? 'Category' : 'Filters'}
        opener={opener}
        onClose={() => pop(depth)}
        onBack={depth === 2 ? () => pop() : undefined}
        footer={
          <>
            <Button variant='text' onClick={() => setResets(resets + 1)}>
              Reset
            </Button>
            <Button onClick={() => pop(depth)}>Show 6 transactions</Button>
          </>
        }
      >
        <FiltersBody key={resets} step={depth === 2 ? 2 : 1} onCategory={push} />
      </Layer>
    </>
  );
}

function AboveDemo() {
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <div className='flex justify-center wide:pt-60'>
      <Button
        data-sample='above-open'
        variant='soft'
        icon={<Tag />}
        onClick={(event) => {
          setOpener(event.currentTarget);
          setOpen(true);
        }}
      >
        Tag
      </Button>
      <Layer above open={open} title='Add a tag' opener={opener} onClose={() => setOpen(false)}>
        <p className='text-copy text-ink-soft'>3 selected transactions</p>
      </Layer>
    </div>
  );
}

function RoomyDemo({roomy, named}: {roomy: 'side' | 'middle'; named: boolean}) {
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const [bank, setBank] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  return (
    <>
      <Button
        data-sample={`${roomy}-open`}
        variant='soft'
        onClick={(event) => {
          setOpener(named ? event.currentTarget : null);
          setBank(null);
          setStarting(false);
          setOpen(true);
        }}
      >
        {roomy === 'side' ? 'Along the right edge' : 'In the middle, opened by no button'}
      </Button>
      <Layer steps open={open} roomy={roomy} opener={opener} onClose={() => setOpen(false)}>
        {bank === null ? (
          <LayerStep title='Connect a bank'>
            <SearchList
              leadsOn
              label='Search 3 banks'
              items={['Example Bank', 'Example Savings', LONG_NAME].map((name) => ({
                value: name,
                label: name,
                mark: <Mark size='choice' icon={<Landmark />} />,
              }))}
              empty='No matches'
              value={null}
              onValueChange={setBank}
            />
          </LayerStep>
        ) : (
          <LayerStep
            title={`Connect ${bank}`}
            onBack={() => setBank(null)}
            backLocked={starting}
            footer={
              <Button busy={starting} busyLabel='Starting…' onClick={() => setStarting(true)}>
                Continue
              </Button>
            }
          >
            <p className='text-copy text-ink-soft'>You approve access at the bank.</p>
          </LayerStep>
        )}
      </Layer>
    </>
  );
}

function AlreadyOpenDemo() {
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        data-sample='already-open'
        variant='soft'
        onClick={(event) => {
          setOpener(event.currentTarget);
          setOpen(true);
        }}
      >
        Open as a link does
      </Button>
      {open && (
        <Layer open alreadyOpen title='Transaction' opener={opener} onClose={() => setOpen(false)}>
          <p className='text-copy text-ink-soft'>Example Shop · 18 Jun</p>
        </Layer>
      )}
    </>
  );
}

const TRANSACTIONS = [
  {id: 'shop', title: 'Example Shop', detail: 'Groceries · 18 Jun', value: '−€11.71'},
  {id: 'transit', title: 'City Transit', detail: 'Transportation · 18 Jun', value: '−€3.44'},
  {id: 'cafe', title: 'Example Café', detail: 'Eating out · 17 Jun', value: '−€4.20'},
  {id: 'long', title: LONG_NAME, detail: `${UNBROKEN} · 16 Jun`, value: '−€1,234,567.89'},
];

function TransactionBody() {
  const [note, setNote] = useState('');
  const [others, setOthers] = useState(false);
  return (
    <div className='flex flex-col gap-3'>
      <TextField
        data-sample='panel-note'
        label='Note'
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
      <Switch
        label='Include other visits'
        detail='4 more at Example Shop'
        checked={others}
        onCheckedChange={setOthers}
      />
    </div>
  );
}

function PanelDemo() {
  const {depth, push, pop} = useHistorySteps('panel');
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  return (
    <div className='grid gap-edge wide:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]'>
      <div>
        {TRANSACTIONS.map((transaction) => (
          <Row
            key={transaction.id}
            data-sample={`panel-row-${transaction.id}`}
            selected={depth > 0 && openId === transaction.id}
            leading={<Mark icon={<ShoppingBasket />} />}
            title={transaction.title}
            detail={transaction.detail}
            value={transaction.value}
            onClick={(event) => {
              setOpener(event.currentTarget);
              setOpenId(transaction.id);
              if (depth === 0) push();
            }}
          />
        ))}
      </div>
      <div ref={setHost} data-sample='panel-host' className='min-h-0' />
      <Layer
        open={depth > 0}
        title='Transaction'
        opener={opener}
        panel={host}
        onClose={() => pop()}
        action={
          <Button variant='header' data-sample='panel-undo'>
            Undo
          </Button>
        }
      >
        <TransactionBody key={openId} />
      </Layer>
    </div>
  );
}

function MenuDemo() {
  const {depth, push, pop} = useHistorySteps('menu');
  const [sort, setSort] = useState('newest');
  return (
    <Menu
      title='Actions'
      open={depth > 0}
      onOpenChange={(open) => (open ? push() : pop())}
      trigger={
        <IconButton data-sample='menu-open' label='Transaction actions' icon={<Ellipsis />} />
      }
    >
      <MenuItem icon={<SquareCheck />} onSelect={() => undefined}>
        Select transactions
      </MenuItem>
      <MenuItem icon={<ArrowDownUp />} value='Newest first' opensDialog onSelect={() => undefined}>
        Order
      </MenuItem>
      <MenuItem icon={<Download />} onSelect={() => undefined} disabled>
        Export 1,769 transactions
      </MenuItem>
      <MenuItem
        icon={<RotateCcw />}
        onSelect={() => undefined}
        reason={'Offline\u00a0· Connect to undo'}
      >
        Undo last bulk edit
      </MenuItem>
      <MenuGroup label='Sort by'>
        <MenuRadioGroup value={sort} onValueChange={setSort}>
          {SORTS.map((option) => (
            <MenuRadioItem key={option.value} value={option.value}>
              {option.label}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuGroup>
    </Menu>
  );
}

function FocusedMenuDemo() {
  const {depth, push, pop} = useHistorySteps('focused-menu');
  return (
    <Menu
      title='Actions'
      open={depth > 0}
      onOpenChange={(open) => (open ? push() : pop())}
      trigger={
        <Button data-sample='menu-focus-open' variant='soft'>
          Open
        </Button>
      }
    >
      <span
        hidden
        ref={(content) => {
          if (content) content.parentElement!.dataset.force = 'focus';
        }}
      />
      <MenuItem icon={<SquareCheck />} onSelect={() => undefined}>
        Select transactions
      </MenuItem>
    </Menu>
  );
}

function SelectDemo() {
  const {depth, push, pop} = useHistorySteps('select');
  const [period, setPeriod] = useState('june');
  return (
    <div data-sample='select' className='w-fit'>
      <Select
        label='Dates'
        value={period}
        onValueChange={setPeriod}
        options={PERIODS}
        open={depth > 0}
        onOpenChange={(open) => (open ? push() : pop())}
      />
    </div>
  );
}

function DialogDemo() {
  const {depth, push, pop} = useHistorySteps('dialog');
  return (
    <>
      <Button data-sample='dialog-open' variant='soft' icon={<Trash2 />} onClick={push}>
        Delete account
      </Button>
      <Dialog
        open={depth > 0}
        onOpenChange={(open) => (open ? push() : pop())}
        negative
        title='Delete this account?'
        detail='Its 240 transactions are deleted too.'
        confirm='Delete account'
        onConfirm={() => {
          pop();
          notice('Account deleted');
        }}
      />
    </>
  );
}

function ListDemos() {
  const [many, setMany] = useState<string[]>(['Groceries', 'Travel']);
  const [one, setOne] = useState<string | null>('Housing and utilities');
  return (
    <Specimens>
      <Specimen state='Several, searchable'>
        <div data-sample='search-list'>
          <SearchList
            multiple
            label='Find category'
            empty={NO_MATCHES}
            items={FEW_CATEGORIES}
            value={many}
            onValueChange={setMany}
          />
        </div>
        <p data-sample='search-list-chosen' className='pt-2 font-text text-detail text-ink-quiet'>
          Chosen: {many.join(', ')}
        </p>
      </Specimen>
      <Specimen state='One, searchable'>
        <div data-sample='search-one'>
          <SearchList
            label='Find category'
            empty={NO_MATCHES}
            items={FEW_CATEGORIES}
            value={one}
            onValueChange={setOne}
          />
        </div>
      </Specimen>
      <Specimen state='In groups, with a button that clears the search'>
        <div data-sample='search-groups'>
          <SearchList
            clearable
            label='Find category'
            empty={NO_MATCHES}
            defaultQuery='e'
            items={FEW_CATEGORIES.map((item, index) => ({
              ...item,
              group: index < 2 ? 'Often used' : 'Others',
            }))}
            value={one}
            onValueChange={setOne}
          />
        </div>
      </Specimen>
      <Specimen state='No matches'>
        <div data-sample='search-none'>
          <SearchList
            label='Find category'
            empty={NO_MATCHES}
            defaultQuery='Example query'
            items={FEW_CATEGORIES}
            value={null}
            onValueChange={() => undefined}
          />
        </div>
      </Specimen>
      <Specimen state='Loading'>
        <div data-sample='search-loading'>
          <SearchList
            label='Find or add a tag'
            empty={NO_MATCHES}
            instead={<ChoiceBones label='Loading your tags' count={3} />}
            items={[]}
            value={null}
            onValueChange={() => undefined}
          />
        </div>
      </Specimen>
      <Specimen state='Loading lines with a mark, a detail and a tick'>
        <div data-sample='choice-bones'>
          <ChoiceBones detailed label='Loading accounts…' count={2} />
        </div>
      </Specimen>
      <Specimen state='Failed to load'>
        <SearchList
          label='Find or add a tag'
          empty={NO_MATCHES}
          instead={
            <FailedLoad
              size='line'
              title="Couldn't load your tags"
              failure={{
                error: new HttpError(500, 'Internal Server Error'),
                retry: () => new Promise((resolve) => setTimeout(resolve, 1000)),
              }}
            />
          }
          items={[]}
          value={null}
          onValueChange={() => undefined}
        />
      </Specimen>
    </Specimens>
  );
}

const CHOICE_DETAIL = ['Stays in your list, not counted'] as const;

function ChoiceStates() {
  return (
    <Specimens>
      <Specimen state='Default'>
        <Choice data-sample='choice' checked={false}>
          June
        </Choice>
      </Specimen>
      <Specimen state='Chosen'>
        <Choice data-sample='choice-checked' checked>
          All time
        </Choice>
      </Specimen>
      <Specimen state='Hover'>
        <Choice data-sample='choice-hover' data-force='hover' checked={false}>
          June
        </Choice>
      </Specimen>
      <Specimen state='Focus'>
        <Choice data-sample='choice-focus' data-force='focus' checked={false}>
          June
        </Choice>
      </Specimen>
      <Specimen state='Pressed'>
        <Choice data-force='hover press' checked={false}>
          June
        </Choice>
      </Specimen>
      <Specimen state='Disabled'>
        <Choice disabled checked={false}>
          June
        </Choice>
      </Specimen>
      <Specimen state='Several, ticked, with a mark'>
        <Choice
          data-sample='choice-many'
          many
          checked
          mark={<Mark size='choice' tone='var(--color-positive)' icon={<ShoppingBasket />} />}
        >
          Groceries
        </Choice>
      </Specimen>
      <Specimen state='Several, not ticked'>
        <Choice data-sample='choice-many-off' many checked={false}>
          Eating out
        </Choice>
      </Specimen>
      <Specimen state='Long text'>
        <Choice data-sample='choice-long' className='max-w-64' many checked>
          {UNBROKEN}
        </Choice>
      </Specimen>
      <Specimen state='With a line under the name'>
        <Choice data-sample='choice-detail' checked={false} detail={CHOICE_DETAIL}>
          Left out
        </Choice>
      </Specimen>
      <Specimen state='With two lines under the name, chosen'>
        <Choice
          data-sample='choice-detail-two'
          checked
          detail={['Between your accounts, not counted', 'Matched by IBAN']}
        >
          Own transfer
        </Choice>
      </Specimen>
      <Specimen state='Saving'>
        <Choice
          data-sample='choice-saving'
          checked={false}
          detail={CHOICE_DETAIL}
          outcome='saving'
          locked='saving'
        >
          Left out
        </Choice>
      </Specimen>
      <Specimen state="Couldn't save">
        <Choice data-sample='choice-failed' checked={false} detail={CHOICE_DETAIL} outcome='failed'>
          Left out
        </Choice>
      </Specimen>
      <Specimen state='Offline'>
        <Choice
          data-sample='choice-offline'
          checked={false}
          detail={CHOICE_DETAIL}
          locked='offline'
        >
          Left out
        </Choice>
      </Specimen>
      <Specimen state='Leads to more choices'>
        <ChoiceStep
          data-sample='choice-step'
          icon={<ShoppingBasket />}
          label='Category'
          value='Groceries'
          empty='Any'
        />
      </Specimen>
      <Specimen state='Leads to more choices, nothing chosen'>
        <ChoiceStep
          data-sample='choice-step-empty'
          className='max-w-64'
          icon={<ShoppingBasket />}
          label='Category'
          empty='Any'
        />
      </Specimen>
      <Specimen state='Leads to more choices, long label and nothing chosen'>
        <ChoiceStep
          data-sample='choice-step-short'
          className='max-w-52'
          icon={<ShoppingBasket />}
          label='Category source'
          empty='Any'
        />
      </Specimen>
      <Specimen state='Leads to more choices, long value'>
        <ChoiceStep
          data-sample='choice-step-long'
          className='max-w-64'
          icon={<ShoppingBasket />}
          label='Category'
          value='Groceries, Eating out, Home improvement, Transportation, Shopping'
          empty='Any'
        />
      </Specimen>
      <Specimen state='Leads to more choices, long value without spaces'>
        <ChoiceStep
          data-sample='choice-step-unbroken'
          className='max-w-64'
          icon={<ShoppingBasket />}
          label='Category'
          value={UNBROKEN}
          empty='Any'
        />
      </Specimen>
    </Specimens>
  );
}

function TabsDemo() {
  const [metric, setMetric] = useState('spending');
  const [length, setLength] = useState('month');
  const [span, setSpan] = useState('month');
  return (
    <Specimens>
      <Specimen state='Two, with panels'>
        <div data-sample='tabs'>
          <Tabs
            label='Chart metric'
            value={metric}
            onValueChange={setMetric}
            items={[
              {value: 'spending', label: 'Spending'},
              {value: 'income', label: 'Income'},
            ]}
          >
            <TabPanel value='spending'>
              <p className='py-3 font-text text-copy text-ink-soft'>
                Spending up to and including 18 June.
              </p>
            </TabPanel>
            <TabPanel value='income'>
              <p className='py-3 font-text text-copy text-ink-soft'>Income through 18 June.</p>
            </TabPanel>
          </Tabs>
        </div>
      </Specimen>
      <Specimen state='Focus on a panel'>
        <ForcedWithin data-sample='panel-focus' force='focus' parts='[role=tabpanel]'>
          <Tabs
            label='Figure in a focused panel'
            value='spending'
            onValueChange={() => undefined}
            items={[{value: 'spending', label: 'Spending'}]}
          >
            <TabPanel value='spending'>
              <p className='py-3 font-text text-copy text-ink-soft'>
                Spending up to and including 18 June.
              </p>
            </TabPanel>
          </Tabs>
        </ForcedWithin>
      </Specimen>
      <Specimen state='Four, long labels'>
        <Tabs
          label='Period length'
          value={length}
          onValueChange={setLength}
          items={[
            {value: 'week', label: 'Week'},
            {value: 'month', label: 'Month'},
            {value: 'year', label: 'Year'},
            {value: 'custom', label: 'Custom dates'},
          ]}
        />
      </Specimen>
      <Specimen state='Five that wrap where they do not fit'>
        <div data-sample='tabs-wrap' className='max-w-60'>
          <Tabs
            wraps
            label='Length'
            value={span}
            onValueChange={setSpan}
            items={[
              {value: 'week', label: 'Week'},
              {value: 'month', label: 'Month'},
              {value: 'quarter', label: 'Quarter'},
              {value: 'year', label: 'Year'},
              {value: 'custom', label: 'Custom'},
            ]}
          />
        </div>
      </Specimen>
      <Specimen state='Hover, focus and pressed'>
        <Tabs
          label='Tab states'
          value='month'
          onValueChange={() => undefined}
          items={[
            {value: 'week', label: 'Hover', 'data-force': 'hover', 'data-sample': 'tab-hover'},
            {value: 'month', label: 'Focus', 'data-force': 'focus', 'data-sample': 'tab-focus'},
            {
              value: 'year',
              label: 'Pressed',
              'data-force': 'hover press',
              'data-sample': 'tab-press',
            },
          ]}
        />
      </Specimen>
    </Specimens>
  );
}

function SwitchStates() {
  const [on, setOn] = useState(true);
  return (
    <Specimens>
      <Specimen state='Off'>
        <Switch
          data-sample='switch'
          label='Include other visits'
          detail='107 more at Example Shop'
          checked={false}
          onCheckedChange={() => undefined}
        />
      </Specimen>
      <Specimen state='On'>
        <Switch
          data-sample='switch-on'
          label='Include other visits'
          detail='107 more at Example Shop'
          checked={on}
          onCheckedChange={setOn}
        />
      </Specimen>
      <Specimen state='Hover'>
        <Switch
          data-sample='switch-hover'
          data-force='hover'
          label='Include other visits'
          checked={false}
          onCheckedChange={() => undefined}
        />
      </Specimen>
      <Specimen state='Focus'>
        <Switch
          data-sample='switch-focus'
          data-force='focus'
          label='Include other visits'
          checked={false}
          onCheckedChange={() => undefined}
        />
      </Specimen>
      <Specimen state='Pressed'>
        <Switch
          data-sample='switch-press'
          data-force='hover press'
          label='Include other visits'
          checked={false}
          onCheckedChange={() => undefined}
        />
      </Specimen>
      <Specimen state='Disabled'>
        <Switch
          data-sample='switch-disabled'
          label='Include other visits'
          checked
          disabled
          onCheckedChange={() => undefined}
        />
      </Specimen>
      <Specimen state='Long text'>
        <Switch
          label={LONG_NAME}
          detail={UNBROKEN}
          checked={false}
          onCheckedChange={() => undefined}
        />
      </Specimen>
    </Specimens>
  );
}

function CheckboxStates() {
  const [on, setOn] = useState(true);
  return (
    <Specimens>
      <Specimen state='Ticked'>
        <Checkbox data-sample='checkbox' checked={on} onCheckedChange={setOn}>
          Everyday account
        </Checkbox>
      </Specimen>
      <Specimen state='Not ticked'>
        <Checkbox data-sample='checkbox-off' checked={false} onCheckedChange={() => undefined}>
          Savings account
        </Checkbox>
      </Specimen>
      <Specimen state='Hover'>
        <Checkbox
          data-sample='checkbox-hover'
          data-force='hover'
          checked={false}
          onCheckedChange={() => undefined}
        >
          Savings account
        </Checkbox>
      </Specimen>
      <Specimen state='Pressed'>
        <Checkbox
          data-sample='checkbox-press'
          data-force='hover press'
          checked={false}
          onCheckedChange={() => undefined}
        >
          Savings account
        </Checkbox>
      </Specimen>
      <Specimen state='Focus'>
        <Checkbox
          data-sample='checkbox-focus'
          data-force='focus'
          checked={false}
          onCheckedChange={() => undefined}
        >
          Savings account
        </Checkbox>
      </Specimen>
      <Specimen state='Disabled'>
        <Checkbox
          data-sample='checkbox-disabled'
          checked
          disabled
          onCheckedChange={() => undefined}
        >
          Travel account
        </Checkbox>
      </Specimen>
    </Specimens>
  );
}

const NOTE_FAILED = "Couldn't save the note. Try again.";

function FieldStates() {
  return (
    <Specimens>
      <Specimen state='Empty'>
        <div data-sample='field'>
          <TextField label='Note' placeholder='Add a note' />
        </div>
      </Specimen>
      <Specimen state='Focus'>
        <div data-sample='field-focus'>
          <TextField label='Note' data-force='focus' defaultValue='Birthday present' />
        </div>
      </Specimen>
      <Specimen state='With a hint'>
        <TextField label='Note' hint='Only you can see notes.' defaultValue='Birthday present' />
      </Specimen>
      <Specimen state='Failed'>
        <div data-sample='field-error'>
          <TextField
            label='Note'
            defaultValue='Birthday present'
            failure={{text: NOTE_FAILED, room: [NOTE_FAILED]}}
          />
        </div>
      </Specimen>
      <Specimen state='Disabled'>
        <TextField label='Note' disabled defaultValue='Birthday present' />
      </Specimen>
      <Specimen state='Long text'>
        <TextField label={LONG_NAME} defaultValue={UNBROKEN} />
      </Specimen>
      <Specimen state='Search'>
        <div data-sample='search'>
          <SearchField label='Search transactions' placeholder='Search transactions' />
        </div>
      </Specimen>
      <Specimen state='Search, focus'>
        <div data-sample='search-focus'>
          <SearchField label='Search transactions' data-force='focus' />
        </div>
      </Specimen>
      <Specimen state='Search, disabled'>
        <div data-sample='search-disabled'>
          <SearchField label='Search transactions' disabled />
        </div>
      </Specimen>
      <Specimen state='Date'>
        <div data-sample='date'>
          <DateField label='From' defaultValue='2026-06-01' />
        </div>
      </Specimen>
      <Specimen state='Date, focus'>
        <div data-sample='date-focus'>
          <DateField label='From' data-force='focus' defaultValue='2026-06-01' />
        </div>
      </Specimen>
      <Specimen state='Date, disabled'>
        <div data-sample='date-disabled'>
          <DateField label='From' disabled defaultValue='2026-06-01' />
        </div>
      </Specimen>
    </Specimens>
  );
}

const WRONG_DATES = 'The start date is after the end date.';

function DateRangeStates() {
  const [chosen, setChosen] = useState<DateRangeValue>({
    preset: 'june',
    from: '2026-06-01',
    to: '2026-06-30',
  });
  const [custom, setCustom] = useState<DateRangeValue>({
    preset: null,
    from: '2026-06-03',
    to: '2026-06-12',
  });
  const [wrong, setWrong] = useState<DateRangeValue>({
    preset: null,
    from: '2026-06-28',
    to: '2026-06-12',
  });
  return (
    <Specimens>
      <Specimen state='A preset chosen'>
        <div data-sample='date-range'>
          <DateRange presets={PERIODS} value={chosen} onChange={setChosen} />
        </div>
      </Specimen>
      <Specimen state='Own dates'>
        <div data-sample='date-range-custom'>
          <DateRange presets={PERIODS} value={custom} onChange={setCustom} />
        </div>
      </Specimen>
      <Specimen state='The first date after the last'>
        <div data-sample='date-range-wrong'>
          <DateRange
            presets={PERIODS}
            value={wrong}
            onChange={setWrong}
            failure={{
              text: wrong.from && wrong.to && wrong.from > wrong.to ? WRONG_DATES : undefined,
              room: [WRONG_DATES],
            }}
          />
        </div>
      </Specimen>
    </Specimens>
  );
}

const CONFIRMING = 'catalogue-confirming';

const NOTICES = [
  {
    sample: 'notice-open',
    state: 'With Undo',
    raise: () =>
      notice('12 transactions changed to Groceries', {
        action: {label: 'Undo', run: () => notice('Change undone')},
      }),
  },
  {
    sample: 'notice-short-open',
    state: 'Short, with an action',
    raise: () => notice('Imported 1 file', {action: {label: 'View', run: () => undefined}}),
  },
  {sample: 'notice-plain-open', state: 'Text only', raise: () => notice('Export ready')},
  {
    sample: 'notice-detail-open',
    state: 'Second line',
    raise: () => notice('Email changed', {description: "You'll now log in with user@example.com."}),
  },
  {
    sample: 'notice-failure-open',
    state: 'Failure',
    raise: () => notice.failure("Couldn't save the note. Try again."),
  },
  {
    sample: 'notice-long-open',
    state: 'Failure, longest text',
    raise: () =>
      notice.failure(
        "Can't reach Wisp, so your change wasn't confirmed. Check whether it went through before you try again.",
        {
          id: 'catalogue-long',
          description: 'Bakery_with_an_unbreakable_name_that_runs_past_the_edge_of_a_narrow_phone',
          action: {label: 'Undo last bulk edit', run: () => undefined},
        },
      ),
  },
  {
    sample: 'notice-stays-open',
    state: 'Warning that stays',
    raise: () =>
      notice.warning("Can't save data for offline use", {
        id: 'catalogue-stays',
        description: 'The browser refused to store it. What you open now may not work offline.',
        stays: true,
      }),
  },
  {
    sample: 'notice-waiting-open',
    state: 'Waiting',
    raise: () => notice.waiting('Confirming your new email…', {id: CONFIRMING}),
  },
  {
    sample: 'notice-result-open',
    state: 'Result in its place',
    raise: () => notice('Email changed', {id: CONFIRMING}),
  },
  {
    sample: 'notice-slow-open',
    state: 'Action under way',
    raise: () =>
      notice('4 transactions left out of totals', {
        action: {label: 'Undo', run: () => new Promise((resolve) => setTimeout(resolve, 8000))},
      }),
  },
];

function NoticeDemo() {
  return (
    <div className='flex flex-wrap gap-6'>
      {NOTICES.map(({sample, state, raise}) => (
        <Button key={sample} data-sample={sample} variant='soft' onClick={raise}>
          {state}
        </Button>
      ))}
    </div>
  );
}

export function Interactive() {
  return (
    <>
      <Chapter id='layers' title='Sheets, popovers and panels'>
        <Specimens>
          <Specimen state='Steps, fields and a long list'>
            <FiltersDemo />
          </Specimen>
          <Specimen state='Above its button on a wide screen'>
            <AboveDemo />
          </Specimen>
          <Specimen state='Named by the link that opened the page'>
            <AlreadyOpenDemo />
          </Specimen>
          <Specimen state='Roomy on a wide screen, with steps'>
            <RoomyDemo roomy='side' named />
            <RoomyDemo roomy='middle' named={false} />
          </Specimen>
          <Specimen state='Side panel on a wide screen'>
            <PanelDemo />
          </Specimen>
        </Specimens>
      </Chapter>

      <Chapter id='menus' title='Menus and selects'>
        <Specimens>
          <Specimen state='Actions and a choice'>
            <MenuDemo />
          </Specimen>
          <Specimen state='Focus on the part of a menu that scrolls'>
            <FocusedMenuDemo />
          </Specimen>
          <Specimen state='Select'>
            <SelectDemo />
          </Specimen>
        </Specimens>
      </Chapter>

      <Chapter id='dialogs' title='Dialogs'>
        <DialogDemo />
      </Chapter>

      <Chapter id='choices' title='Lists to choose from'>
        <ChoiceStates />
        <div className='pt-8'>
          <ListDemos />
        </div>
      </Chapter>

      <Chapter id='tabs' title='Tabs'>
        <TabsDemo />
      </Chapter>

      <Chapter id='switches' title='Switches'>
        <SwitchStates />
      </Chapter>

      <Chapter id='checkboxes' title='Checkboxes'>
        <CheckboxStates />
      </Chapter>

      <Chapter id='fields' title='Fields'>
        <FieldStates />
      </Chapter>

      <Chapter id='date-ranges' title='Date ranges'>
        <DateRangeStates />
      </Chapter>

      <Chapter id='tooltips' title='Tooltips'>
        <Tooltip label='Copy reference'>
          <IconButton data-sample='tooltip-open' label='Copy reference' icon={<Copy />} />
        </Tooltip>
      </Chapter>

      <Chapter id='notices' title='Notices'>
        <NoticeDemo />
      </Chapter>
    </>
  );
}
