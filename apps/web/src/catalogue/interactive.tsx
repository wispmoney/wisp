import {TAG_COLORS} from '@wisp/contracts';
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
  Plane,
  Plus,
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

import {Button, TextLink} from '@/components/core/button';
import {Checkbox} from '@/components/core/checkbox';
import {Choice, ChoiceBones, ChoiceStep} from '@/components/core/choice';
import {DateRange, type DateRangeValue} from '@/components/core/date-range';
import {Dialog} from '@/components/core/dialog';
import {FailedLineRoom, FailedLoad} from '@/components/core/failed-load';
import {DateField, SearchField, TextField} from '@/components/core/field';
import {IconButton} from '@/components/core/icon-button';
import {KeyHint} from '@/components/core/key-hint';
import {Layer} from '@/components/core/layer';
import {LayerIntro} from '@/components/core/layer-intro';
import {Mark} from '@/components/core/mark';
import {
  Menu,
  MenuGroup,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  StepMenu,
} from '@/components/core/menu';
import {notice} from '@/components/core/notice';
import {PageSwitch} from '@/components/core/page-switch';
import {Row, RowCheckbox, RowCheckboxBones} from '@/components/core/row';
import {type SearchItem, SearchList} from '@/components/core/search-list';
import {Select} from '@/components/core/select';
import {StepMovement} from '@/components/core/step-movement';
import {Switch} from '@/components/core/switch';
import {TabPanel, TabStrip, Tabs, TabsBone} from '@/components/core/tabs';
import {RowTooltip, Tooltip} from '@/components/core/tooltip';
import {Unfold} from '@/components/core/unfold';
import {TagLabels} from '@/features/banking/components/row-signs';
import {TagLabel} from '@/features/banking/components/tag-label';
import {HttpError} from '@/utils/api';
import {inTurn} from '@/utils/in-turn';
import {offlineReason} from '@/utils/offline-reason';
import {PAGE_LOADED_AT} from '@/utils/saved-data';

import {Chapter, ForcedWithin, LONG_NAME, Specimen, Specimens, Typed, UNBROKEN} from './parts';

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
          what='category'
          items={CATEGORIES}
          value={categories}
          onValueChange={setCategories}
        />
      )}
      <div hidden={step === 2} className='flex flex-col gap-3'>
        <DateRange presets={PERIODS} value={dates} onChange={setDates} />
        <TextField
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

const STEPS: [string, ...string[]] = ['Example Shop', 'City Transit', 'Example Café'];

function StepDemo() {
  const [step, setStep] = useState(0);
  return (
    <div data-sample='step-movement'>
      <div className='overflow-x-clip'>
        <StepMovement step={inTurn(STEPS, step)} place={step}>
          <p className='font-display text-identity text-ink'>{inTurn(STEPS, step)}</p>
        </StepMovement>
      </div>
      <div className='flex gap-x-6'>
        <Button variant='text' disabled={step === 0} onClick={() => setStep(step - 1)}>
          Previous step
        </Button>
        <Button
          variant='text'
          disabled={step === STEPS.length - 1}
          onClick={() => setStep(step + 1)}
        >
          Next step
        </Button>
      </div>
    </div>
  );
}

function StepsUnderDemo() {
  const [under, setUnder] = useState<string | null>(null);
  return (
    <div data-sample='steps-under'>
      <div className='overflow-x-clip'>
        <StepMovement step={under ?? 'filters'} place={under ? 1 : 0}>
          <p className='font-display text-identity text-ink'>{under ?? 'Filters'}</p>
        </StepMovement>
      </div>
      <div className='flex gap-x-6'>
        {under ? (
          <Button variant='text' onClick={() => setUnder(null)}>
            Back to Filters
          </Button>
        ) : (
          ['Dates', 'Category'].map((name) => (
            <Button key={name} variant='text' onClick={() => setUnder(name)}>
              {name}
            </Button>
          ))
        )}
      </div>
    </div>
  );
}

function TallDemo() {
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  return (
    <>
      <Button
        data-sample='tall-open'
        variant='soft'
        onClick={(event) => {
          setOpener(event.currentTarget);
          setOpen(true);
        }}
      >
        Go through the shops
      </Button>
      <Layer
        tall
        open={open}
        title='Shops'
        opener={opener}
        onClose={() => setOpen(false)}
        progress={step / STEPS.length}
        action={<span className='text-detail text-ink-quiet'>{STEPS.length - step} left</span>}
        footer={
          <>
            <Button
              variant='text'
              trailingIcon={<KeyHint>←</KeyHint>}
              disabled={step === 0}
              onClick={() => setStep(step - 1)}
            >
              Previous
            </Button>
            <Button
              variant='text'
              className='ml-auto'
              icon={<KeyHint>→</KeyHint>}
              disabled={step === STEPS.length - 1}
              onClick={() => setStep(step + 1)}
            >
              Next
            </Button>
          </>
        }
      >
        <StepMovement step={inTurn(STEPS, step)} place={step}>
          <p className='font-display text-identity text-ink'>{inTurn(STEPS, step)}</p>
          <p className='text-copy text-ink-soft'>{step % 2 ? 'One line' : LONG_NAME.repeat(12)}</p>
        </StepMovement>
      </Layer>
    </>
  );
}

function CentredDemo() {
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        data-sample='centred-open'
        variant='soft'
        onClick={(event) => {
          setOpener(event.currentTarget);
          setOpen(true);
        }}
      >
        Change a name
      </Button>
      <Layer centred open={open} title='Change name' opener={opener} onClose={() => setOpen(false)}>
        <LayerIntro>As high as what is in it</LayerIntro>
      </Layer>
    </>
  );
}

function FailedIntroDemo() {
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        data-sample='centred-failed-open'
        variant='soft'
        onClick={(event) => {
          setOpener(event.currentTarget);
          setOpen(true);
        }}
      >
        Change an email
      </Button>
      <Layer centred open={open} title='Change name' opener={opener} onClose={() => setOpen(false)}>
        <LayerIntro
          failure={
            <FailedLoad
              size='line'
              isInForm
              title={CHECK_FAILED}
              failure={{error: null, retry: () => undefined}}
            />
          }
          room={<FailedLineRoom title={CHECK_FAILED} />}
        >
          As high as what is in it
        </LayerIntro>
      </Layer>
    </>
  );
}

const CHECK_FAILED = "Couldn't check your name";

function SearchLayerDemo() {
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        data-sample='search-layer-open'
        variant='soft'
        onClick={(event) => {
          setOpener(event.currentTarget);
          setOpen(true);
        }}
      >
        Search everything
      </Button>
      <Layer
        tall
        centred
        open={open}
        title='Search everything'
        opener={opener}
        onClose={() => setOpen(false)}
        search={<Typed>{(typed) => <SearchField label='Search everything' {...typed} />}</Typed>}
      >
        <p className='text-copy text-ink-soft'>What was found</p>
      </Layer>
    </>
  );
}

function HeldLayersDemo() {
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState<'waiting' | 'shown'>();
  const close = () => setOpen(undefined);
  const layer = {title: 'New access token', onClose: close};
  return (
    <div className='flex flex-wrap gap-3'>
      <Button
        data-sample='locked-layer-open'
        variant='soft'
        onClick={(event) => {
          setOpener(event.currentTarget);
          setOpen('waiting');
        }}
      >
        Create a token
      </Button>
      <Button
        data-sample='once-layer-open'
        variant='soft'
        onClick={(event) => {
          setOpener(event.currentTarget);
          setOpen('shown');
        }}
      >
        Show a new token
      </Button>
      <Layer {...layer} opener={opener} centred locked open={open === 'waiting'}>
        <Button variant='text' onClick={close}>
          The answer arrives
        </Button>
      </Layer>
      <Layer {...layer} opener={opener} centred showsOnce open={open === 'shown'}>
        <Button variant='text' onClick={close}>
          Done
        </Button>
      </Layer>
    </div>
  );
}

function UnfoldDemo() {
  const [open, setOpen] = useState(false);
  return (
    <div data-sample='unfold'>
      <Button
        variant='text'
        aria-expanded={open}
        aria-controls='unfold-demo'
        onClick={() => setOpen(!open)}
      >
        3 payments
      </Button>
      <Unfold open={open} id='unfold-demo'>
        {STEPS.map((name) => (
          <Choice key={name} many checked>
            {name}
          </Choice>
        ))}
      </Unfold>
      <p className='font-text text-copy text-ink-soft'>What follows moves along</p>
    </div>
  );
}

const SAVE_FAILED = "Couldn't save. Try again.";

function FoldedListDemo() {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState<string | null>(null);
  return (
    <div data-sample='search-folded'>
      <SearchList
        label='Find category'
        what='category'
        folded={{
          label: 'All categories',
          icon: <Tag />,
          hint: <KeyHint>/</KeyHint>,
          open,
          onOpen: () => setOpen(true),
        }}
        items={FEW_CATEGORIES.map((item, index) => ({...item, onlyFound: index === 0}))}
        value={value}
        saves={{item: value, saving: false, failure: {text: undefined, room: [SAVE_FAILED]}}}
        onValueChange={setValue}
      />
    </div>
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

function FromStartDemo() {
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <div className='flex'>
      <Button
        data-sample='start-open'
        variant='text'
        onClick={(event) => {
          setOpener(event.currentTarget);
          setOpen(true);
        }}
      >
        2 accounts
      </Button>
      <Layer
        startsAtOpener
        open={open}
        title='Accounts'
        opener={opener}
        onClose={() => setOpen(false)}
      >
        <p className='text-copy text-ink-soft'>Daily spending</p>
      </Layer>
    </div>
  );
}

function RoomyDemo() {
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <div className='flex'>
      <Button
        data-sample='roomy-open'
        variant='text'
        onClick={(event) => {
          setOpener(event.currentTarget);
          setOpen(true);
        }}
      >
        To do
      </Button>
      <Layer roomy open={open} title='To do' opener={opener} onClose={() => setOpen(false)}>
        <p className='text-copy text-ink-soft'>Rows with an action and a close button</p>
      </Layer>
    </div>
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

function BackDemo() {
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <Button
        data-sample='back-open'
        variant='soft'
        onClick={(event) => {
          setOpener(event.currentTarget);
          setOpen(true);
        }}
      >
        Open a second step
      </Button>
      <Layer open={open} title='Category' opener={opener} onBack={close} onClose={close}>
        <p className='text-copy text-ink-soft'>Back leads to the first step</p>
      </Layer>
    </>
  );
}

const TRANSACTIONS = [
  {id: 'shop', title: 'Example Shop', detail: 'Groceries · 18 Jun', value: '−€11.71'},
  {id: 'transit', title: 'City Transit', detail: 'Transportation · 18 Jun', value: '−€3.44'},
  {id: 'cafe', title: 'Example Café', detail: 'Eating out · 17 Jun', value: '−€4.20'},
  {id: 'long', title: LONG_NAME, detail: `${UNBROKEN} · 16 Jun`, value: '−€1,234,567.89'},
] as const;

function TransactionBody() {
  const [note, setNote] = useState('');
  const [others, setOthers] = useState(false);
  return (
    <div className='flex flex-col gap-3'>
      <TextField label='Note' value={note} onChange={(event) => setNote(event.target.value)} />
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
      <div ref={setHost} className='min-h-0' />
      {host && (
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
      )}
    </div>
  );
}

function TallPanelDemo() {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <div className='grid gap-edge wide:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]'>
      <div>
        <Button
          data-sample='tall-panel-open'
          variant='soft'
          onClick={(event) => {
            setOpener(event.currentTarget);
            setOpen(true);
          }}
        >
          Every shop
        </Button>
      </div>
      <div ref={setHost} className='min-h-0' />
      {host && (
        <Layer
          fillsPhone
          open={open}
          title='Every shop'
          opener={opener}
          panel={host}
          onClose={() => setOpen(false)}
        >
          <p className='text-copy text-ink-soft'>One line</p>
        </Layer>
      )}
    </div>
  );
}

const EVERY_TAG = TAG_COLORS.map((color) => ({id: color, name: color, color}));

const TAG_CHOICES: SearchItem[] = (
  [
    ['Shared', 'blue'],
    ['Work', 'orange'],
  ] as const
).map(([label, color]) => ({
  value: label,
  label,
  drawn: <TagLabel tag={{name: label, color}} size='choice' />,
}));

function MenuDemo() {
  const {depth, push, pop} = useHistorySteps('menu');
  const [sort, setSort] = useState('newest');
  const [orders, setOrders] = useState(false);
  return (
    <StepMenu
      title='Actions'
      open={depth > 0}
      onOpenChange={(open) => {
        if (open) setOrders(false);
        return open ? push() : pop();
      }}
      step={
        orders
          ? {
              title: 'Order',
              content: () =>
                SORTS.map((option) => (
                  <Choice
                    key={option.value}
                    checked={sort === option.value}
                    onClick={() => {
                      setSort(option.value);
                      pop();
                    }}
                  >
                    {option.label}
                  </Choice>
                )),
              onBack: () => setOrders(false),
            }
          : null
      }
      trigger={
        <IconButton data-sample='menu-open' label='Transaction actions' icon={<Ellipsis />} />
      }
    >
      <MenuItem icon={<SquareCheck />} onSelect={() => undefined}>
        Select transactions
      </MenuItem>
      <MenuItem
        icon={<ArrowDownUp />}
        value='Newest first'
        opensStep
        onSelect={() => setOrders(true)}
      >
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
    </StepMenu>
  );
}

const MenuStepDemo = () => (
  <StepMenu
    title='Actions'
    onOpenChange={() => undefined}
    step={{
      title: 'Order',
      content: (close) =>
        SORTS.map((option) => (
          <Choice key={option.value} checked={option.value === 'newest'} onClick={close}>
            {option.label}
          </Choice>
        )),
      onBack: () => undefined,
    }}
    trigger={
      <Button data-sample='menu-step-open' variant='soft'>
        Open
      </Button>
    }
  >
    <MenuItem icon={<ArrowDownUp />} value='Newest first' opensStep onSelect={() => undefined}>
      Order
    </MenuItem>
  </StepMenu>
);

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
          content?.closest<HTMLElement>('[data-popup-body]')?.setAttribute('data-force', 'focus');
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

function DetailSelect() {
  const [order, setOrder] = useState<string | null>(null);
  return <Select label='Date order' value={order} options={DATE_ORDERS} onValueChange={setOrder} />;
}

const DATE_ORDERS = [
  {value: 'short', label: 'DD.MM.YYYY', detail: '2 March 2026'},
  {value: 'long', label: 'DD MMM YYYY', detail: `2 March 2026, as in ${LONG_NAME}`},
];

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
            what='category'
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
            what='category'
            items={FEW_CATEGORIES}
            value={one}
            onValueChange={setOne}
          />
        </div>
      </Specimen>
      <Specimen state='In groups'>
        <div data-sample='search-groups'>
          <SearchList
            label='Find category'
            what='category'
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
            what='category'
            defaultQuery='Example query'
            help='Use the name you typed, or try another word.'
            maxLength={40}
            items={FEW_CATEGORIES}
            value={null}
            onValueChange={() => undefined}
          />
        </div>
      </Specimen>
      <Specimen state='Nothing to choose yet'>
        <div data-sample='search-empty'>
          <SearchList
            label='Find tag'
            what='tag'
            empty='No tags yet'
            items={[]}
            value={null}
            onValueChange={() => undefined}
          />
        </div>
      </Specimen>
      <Specimen state='While the list loads'>
        <div data-sample='search-loading'>
          <SearchList
            label='Find merchant'
            what='merchant'
            items={[]}
            value={null}
            onValueChange={() => undefined}
            answer={{
              pending: true,
              loading: 'Loading merchants…',
              failed: "Couldn't load merchants",
              failure: undefined,
            }}
          />
        </div>
      </Specimen>
      <Specimen state='The list failed to load'>
        <div data-sample='search-not-loaded'>
          <SearchList
            label='Find merchant'
            what='merchant'
            items={[]}
            value={null}
            onValueChange={() => undefined}
            answer={{
              pending: false,
              loading: 'Loading merchants…',
              failed: "Couldn't load merchants",
              failure: {error: new Error(), retry: () => new Promise(() => undefined)},
            }}
          />
        </div>
      </Specimen>
      <Specimen state='Tags, with one to add'>
        <div data-sample='search-tags' className='flex flex-col gap-2'>
          <SearchList
            multiple
            label='Find or add a tag'
            what='tag'
            hasOwnStep
            items={TAG_CHOICES}
            value={many}
            onValueChange={setMany}
          />
          <Button data-sample='add-tag' variant='text' className='self-start' icon={<Plus />}>
            {'Add "Holiday"'}
          </Button>
        </div>
      </Specimen>
      <Specimen state='Folded into one line until it is opened'>
        <FoldedListDemo />
      </Specimen>
      <Specimen state='Unfolds in place, nothing can be chosen'>
        <div data-sample='search-folded-off'>
          <SearchList
            label='Find category'
            what='category'
            folded={{
              label: 'All categories',
              icon: <Tag />,
              off: true,
              open: false,
              onOpen: () => undefined,
            }}
            items={FEW_CATEGORIES}
            value={null}
            onValueChange={() => undefined}
          />
        </div>
      </Specimen>
      <Specimen state='Nothing can be chosen'>
        <div data-sample='search-off'>
          <SearchList
            label='Find category'
            what='category'
            items={FEW_CATEGORIES.slice(0, 3)}
            value={null}
            saves={{
              item: null,
              saving: false,
              failure: {text: undefined, room: [SAVE_FAILED]},
              locked: () => 'off',
            }}
            onValueChange={() => undefined}
          />
        </div>
      </Specimen>
      <Specimen state='Offline: it can be searched, but not changed'>
        <div data-sample='search-offline'>
          <SearchList
            off
            line={offlineReason('save')}
            label='Find category'
            what='category'
            items={FEW_CATEGORIES.slice(0, 3)}
            value='Groceries'
            onValueChange={() => undefined}
          />
        </div>
      </Specimen>
      <Specimen state='Saving what was pressed'>
        <div data-sample='search-saving'>
          <SearchList
            label='Find category'
            what='category'
            items={FEW_CATEGORIES.slice(0, 3)}
            value={null}
            saves={{
              item: 'Entertainment',
              saving: true,
              failure: {text: undefined, room: [SAVE_FAILED]},
              locked: () => 'saving',
            }}
            onValueChange={() => undefined}
          />
        </div>
      </Specimen>
      <Specimen state="Couldn't save what was pressed">
        <div data-sample='search-failed'>
          <SearchList
            label='Find category'
            what='category'
            items={FEW_CATEGORIES.slice(0, 3)}
            value={null}
            saves={{
              item: 'Entertainment',
              saving: false,
              failure: {text: SAVE_FAILED, room: [SAVE_FAILED]},
            }}
            onValueChange={() => undefined}
          />
        </div>
      </Specimen>
      <Specimen state='Loading'>
        <div data-sample='search-loading'>
          <SearchList
            label='Find or add a tag'
            what='tag'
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
      <Specimen state='Loading lines with a mark that lead on'>
        <div data-sample='choice-bones-marked'>
          <ChoiceBones marked label='Loading merchants…' count={2} />
        </div>
        <div data-sample='choice-bones-leading-on'>
          <ChoiceBones leadsOn label='Loading banks…' count={2} />
        </div>
      </Specimen>
      <Specimen state='Failed to load'>
        <SearchList
          label='Find or add a tag'
          what='tag'
          instead={
            <FailedLoad
              size='line'
              title="Couldn't load your tags"
              failure={{
                error: new HttpError(500, 'Unavailable'),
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
      <Specimen state='With a note at the right'>
        <Choice data-sample='choice-note' checked note='25 May – 24 Jun'>
          This month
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
      {(
        [
          ['with its key', 'choice-key', {hint: <KeyHint>1</KeyHint>}],
          ['saving', 'choice-press-saving', {saving: true}],
          ['failed', 'choice-press-failed', {failure: {text: SAVE_FAILED, room: [SAVE_FAILED]}}],
        ] as const
      ).map(([state, sample, saves]) => (
        <Specimen key={sample} state={`A press that saves, ${state}`}>
          <Choice
            data-sample={sample}
            checked={false}
            mark={<Mark size='choice' tone='var(--color-positive)' icon={<ShoppingBasket />} />}
            saves={{saving: false, failure: {text: undefined, room: [SAVE_FAILED]}, ...saves}}
          >
            Groceries
          </Choice>
        </Specimen>
      ))}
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
      <Specimen state='Part of the one above'>
        <Choice data-sample='choice-part' many isPartOfAbove checked={false}>
          Own transfers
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
        <Choice data-sample='choice-offline' checked={false} detail={CHOICE_DETAIL} locked='off'>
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
  const [year, setYear] = useState('2009');
  const [period, setPeriod] = useState('2025');
  const [span, setSpan] = useState('month');
  const [view, setView] = useState('income');
  const [grouping, setGrouping] = useState('category');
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
              <p className='py-3 font-text text-copy text-ink-soft'>
                Income up to and including 18 June.
              </p>
            </TabPanel>
          </Tabs>
        </div>
      </Specimen>
      <Specimen state='Something late under the other tab'>
        <div data-sample='tabs-alert' className='max-w-64'>
          <Tabs
            label='Kind with something late'
            canAlert
            value='income'
            onValueChange={() => undefined}
            items={[
              {value: 'bills', label: 'Bills', alert: '1 late'},
              {value: 'income', label: 'Income'},
            ]}
          />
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
      <Specimen state='Three, one name shorter'>
        <div data-sample='tabs-three'>
          <Tabs
            label='Group by'
            value={grouping}
            onValueChange={setGrouping}
            items={[
              {value: 'category', label: 'Category'},
              {value: 'merchant', label: 'Merchant'},
              {value: 'tag', label: 'Tag'},
            ]}
          />
        </div>
      </Specimen>
      <Specimen state='Under a page title'>
        <div data-sample='page-switch'>
          <PageSwitch
            label='Kind under a title'
            canAlert
            value='bills'
            onValueChange={() => undefined}
            items={[
              {value: 'bills', label: 'Bills'},
              {value: 'income', label: 'Income'},
            ]}
          />
        </div>
      </Specimen>
      <Specimen state='Four, on two lines where they do not fit'>
        <div data-sample='tabs-pairs' className='max-w-60'>
          <Tabs
            label='Views'
            value={view}
            onValueChange={setView}
            items={[
              {value: 'spending', label: 'Spending'},
              {value: 'income', label: 'Income'},
              {value: 'left-over', label: 'Left over'},
              {value: 'balance', label: 'Balance'},
            ]}
          />
        </div>
      </Specimen>
      <Specimen state='While its choices are not known'>
        <div data-sample='tabs-bone'>
          <TabsBone />
        </div>
      </Specimen>
      <Specimen state='Five that wrap where they do not fit'>
        <div data-sample='tabs-wrap' className='max-w-60'>
          <Tabs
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
      <Specimen state='More than fit, scrolled to the chosen one'>
        <div data-sample='tabs-strip' className='max-w-60'>
          <TabStrip
            label='Period'
            value={period}
            onValueChange={setPeriod}
            items={[
              {value: 'month', label: 'This month'},
              {value: '6m', label: '6 months'},
              {value: '12m', label: '12 months'},
              {value: '2026', label: '2026'},
              {value: '2025', label: '2025'},
              {value: 'all', label: 'All'},
            ]}
          />
        </div>
      </Specimen>
      <Specimen state='More years than fit, an earlier one chosen'>
        <div data-sample='tabs-earlier'>
          <TabStrip
            label='Period with earlier years'
            value={year}
            onValueChange={setYear}
            items={[
              {value: '12m', label: '12 months'},
              {value: 'all', label: '20 years', spokenLabel: 'Last 20 years'},
              ...['2026', '2025', '2024', '2023'].map((value) => ({value, label: value})),
            ]}
            more={{
              label: 'Earlier',
              title: 'Earlier years',
              options: Array.from({length: 28}, (_, index) => {
                const value = String(2022 - index);
                return {value, label: value};
              }),
            }}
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
          detail='4 more at Example Shop'
          checked={false}
          onCheckedChange={() => undefined}
        />
      </Specimen>
      <Specimen state='Focus'>
        <Switch
          data-sample='switch-focus'
          data-force='focus'
          label='Include other visits'
          detail='4 more at Example Shop'
          checked={false}
          onCheckedChange={() => undefined}
        />
      </Specimen>
      <Specimen state='Pressed'>
        <Switch
          data-sample='switch-press'
          data-force='hover press'
          label='Include other visits'
          detail='4 more at Example Shop'
          checked={false}
          onCheckedChange={() => undefined}
        />
      </Specimen>
      <Specimen state='Disabled'>
        <Switch
          data-sample='switch-disabled'
          label='Include other visits'
          detail='4 more at Example Shop'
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
      <Specimen state='Two accounts in one choice'>
        <Checkbox
          checked
          tickBeside='first-line'
          data-sample='checkbox-pair'
          onCheckedChange={() => undefined}
        >
          <span className='block'>Everyday account</span>
          <span className='block text-detail text-ink-quiet'>Same IBAN as Savings account</span>
        </Checkbox>
      </Specimen>
      <Specimen state='While its form is sent'>
        <Checkbox busy checked data-sample='checkbox-busy' onCheckedChange={() => undefined}>
          Everyday account
        </Checkbox>
      </Specimen>
      <Specimen state='Until its account is read'>
        <Checkbox locked checked data-sample='checkbox-locked' onCheckedChange={() => undefined}>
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

function RowCheckboxStates() {
  const [on, setOn] = useState(false);
  return (
    <Specimens>
      <Specimen state='A group and its rows, one of them ticked'>
        <div className='divide-y divide-rule'>
          <RowCheckbox
            data-sample='row-checkbox-group'
            checked={false}
            mixed
            title='Example Pocket'
            detail='2 transactions'
            onCheckedChange={() => undefined}
          />
          <RowCheckbox
            data-sample='row-checkbox-part'
            isPartOfAbove
            checked
            title='Round-up'
            detail='20 Dec'
            value='-€0.50'
            onCheckedChange={() => undefined}
          />
          <RowCheckbox
            data-sample='row-checkbox-incoming'
            isPartOfAbove
            incoming
            checked={false}
            title={LONG_NAME}
            detail='19 Dec'
            value='+€1,234,567.89'
            onCheckedChange={() => undefined}
          />
        </div>
      </Specimen>
      <Specimen state='A row by itself'>
        <RowCheckbox
          data-sample='row-checkbox'
          checked={on}
          title='Example Fee'
          detail='16 Dec'
          value='-€30.00'
          onCheckedChange={setOn}
        />
      </Specimen>
      <Specimen state='While it is saved'>
        <RowCheckbox
          data-sample='row-checkbox-busy'
          busy
          checked
          title='Example Fee'
          detail='16 Dec'
          value='-€30.00'
          onCheckedChange={() => undefined}
        />
      </Specimen>
      <Specimen state='Loading'>
        <div data-sample='row-checkbox-bones'>
          <RowCheckboxBones count={2} />
        </div>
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
        <div data-sample='text-field-disabled'>
          <TextField label='Note' disabled defaultValue='Birthday present' />
        </div>
      </Specimen>
      <Specimen state='With an action beside its label'>
        <div data-sample='text-field-action'>
          <TextField
            label='Email'
            labelAction={
              <TextLink height='label' to='/reset-password'>
                Use another
              </TextLink>
            }
            defaultValue='user@example.com'
          />
        </div>
      </Specimen>
      <Specimen state='Long text'>
        <TextField label={LONG_NAME} defaultValue={UNBROKEN} />
      </Specimen>
      <Specimen state='Search'>
        <div data-sample='search'>
          <Typed>
            {(typed) => (
              <SearchField
                label='Search transactions'
                placeholder='Search transactions'
                {...typed}
              />
            )}
          </Typed>
        </div>
      </Specimen>
      <Specimen state='Search, its words too long for the field'>
        <div data-sample='search-short-hint' className='w-48'>
          <Typed>
            {(typed) => (
              <SearchField
                label='Search pages, merchants and transactions'
                shortHint='Search'
                {...typed}
              />
            )}
          </Typed>
        </div>
      </Specimen>
      <Specimen state='Search, focus'>
        <div data-sample='search-focus'>
          <Typed>
            {(typed) => <SearchField label='Search transactions' data-force='focus' {...typed} />}
          </Typed>
        </div>
      </Specimen>
      <Specimen state='Search with text to clear'>
        <div data-sample='search-clear'>
          <Typed first='Example Shop'>
            {(typed) => <SearchField label='Search transactions' {...typed} />}
          </Typed>
        </div>
      </Specimen>
      <Specimen state='Search, disabled'>
        <div data-sample='search-disabled'>
          <Typed>
            {(typed) => <SearchField label='Search transactions' disabled {...typed} />}
          </Typed>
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
      <Specimen state='The first date is wrong'>
        <div data-sample='date-range-wrong-from'>
          <DateRange
            presets={[]}
            value={wrong}
            onChange={setWrong}
            wrong='from'
            failure={{text: WRONG_DATES, room: [WRONG_DATES]}}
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
        "Can't reach Wisp, so the change may not be saved. Check it before you try again.",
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
        description: "Your browser didn't allow it. What you open now may not work offline.",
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
          <Specimen state='The movement from one step to the next'>
            <StepDemo />
          </Specimen>
          <Specimen state='The movement from a first step to those under it, and back'>
            <StepsUnderDemo />
          </Specimen>
          <Specimen state='Full height, one fixed height in a dialog on a wide screen'>
            <TallDemo />
          </Specimen>
          <Specimen state='A form, in a dialog on a wide screen'>
            <CentredDemo />
            <FailedIntroDemo />
          </Specimen>
          <Specimen state='Held open until an answer arrives; what is shown once stays through a press outside'>
            <HeldLayersDemo />
          </Specimen>
          <Specimen state='A search field in place of the title, always a dialog'>
            <SearchLayerDemo />
          </Specimen>
          <Specimen state='Lines that unfold in place'>
            <UnfoldDemo />
          </Specimen>
          <Specimen state='Unfolded'>
            <div data-sample='unfold-open'>
              <Unfold open id='unfold-open'>
                <Choice many checked>
                  Example Shop
                </Choice>
              </Unfold>
            </div>
          </Specimen>
          <Specimen state='Above its button on a wide screen'>
            <AboveDemo />
          </Specimen>
          <Specimen state='Wider, for rows with two buttons'>
            <RoomyDemo />
          </Specimen>
          <Specimen state='From the left edge of its button'>
            <FromStartDemo />
          </Specimen>
          <Specimen state='Named by the link that opened the page'>
            <AlreadyOpenDemo />
          </Specimen>
          <Specimen state='A step with Back'>
            <BackDemo />
          </Specimen>
          <Specimen state='Side panel on a wide screen'>
            <PanelDemo />
          </Specimen>
          <Specimen state='Side panel on a wide screen, sheet of a least height on a phone'>
            <TallPanelDemo />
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
          <Specimen state='A step in the sheet a menu is on a phone'>
            <MenuStepDemo />
          </Specimen>
          <Specimen state='Select'>
            <SelectDemo />
          </Specimen>
          <Specimen state='Select, nothing chosen, options with a detail'>
            <div data-sample='select-detail' className='w-fit'>
              <DetailSelect />
            </div>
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
        <RowCheckboxStates />
      </Chapter>

      <Chapter id='fields' title='Fields'>
        <FieldStates />
      </Chapter>

      <Chapter id='date-ranges' title='Date ranges'>
        <DateRangeStates />
      </Chapter>

      <Chapter id='tooltips' title='Tooltips'>
        <div className='flex gap-3'>
          <Tooltip label='Copy reference'>
            <IconButton data-sample='tooltip-open' label='Copy reference' icon={<Copy />} />
          </Tooltip>
          <Tooltip label={<TagLabels tags={EVERY_TAG} />}>
            <IconButton data-sample='tooltip-tags' label='Tags' icon={<Tag />} />
          </Tooltip>
        </div>
        <div className='@container/rows pt-4'>
          <Row
            data-sample='tooltip-row'
            leading={<Mark icon={<Copy />} />}
            title={
              <span>
                Example Shop
                <RowTooltip label='Pending' />
              </span>
            }
            detail='Groceries'
            value='−€11.71'
            onClick={() => undefined}
          />
        </div>
      </Chapter>

      <Chapter id='notices' title='Notices'>
        <NoticeDemo />
      </Chapter>
    </>
  );
}
