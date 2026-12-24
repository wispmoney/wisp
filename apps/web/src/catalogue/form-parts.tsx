import {AUTH_ERROR_MESSAGES} from '@wisp/contracts';
import {Landmark, PiggyBank, Trash2} from 'lucide-react';
import {type ReactNode, useEffect, useState} from 'react';

import {Button} from '@/components/core/button';
import {type ChoiceRow, ChoiceRows} from '@/components/core/choice-rows';
import {Dialog} from '@/components/core/dialog';
import {FactsList} from '@/components/core/facts-list';
import {AmountField, CodeField, CopyField, PasswordField, TextField} from '@/components/core/field';
import {FormMessage, type FormMessageContent} from '@/components/core/form-message';
import {GivesWay} from '@/components/core/gives-way';
import {Layer} from '@/components/core/layer';
import {Mark} from '@/components/core/mark';
import {SelectField} from '@/components/core/select-field';
import {Switch} from '@/components/core/switch';
import {useNotice} from '@/components/core/use-notice';
import {useFailureReport} from '@/hooks/use-failure-report';
import {HttpError, NetworkError} from '@/utils/api';

import {Chapter, ForcedWithin, LONG_NAME, Specimen, Specimens, UNBROKEN} from './parts';

const nothing = () => undefined;
const answered = () => new Promise((resolve) => setTimeout(resolve, 400));
const serverError = new HttpError(500, 'Internal Server Error');

const WRONG_PASSWORD = AUTH_ERROR_MESSAGES.invalid_password;
const WRONG_CODE = "That code didn't work. Enter a new one.";
const PASSWORD_ROOM = [WRONG_PASSWORD];
const CODE_ROOM = [WRONG_CODE];
const AUTHENTICATOR = 'Code from your authenticator app';

const Forced = ({sample, children}: {sample: string; children: ReactNode}) => (
  <ForcedWithin data-sample={sample} parts='input' force='focus'>
    {children}
  </ForcedWithin>
);

const REFUSALS = ['password', 'code'] as const;

function RefusedForm() {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<'password' | 'code' | null>(null);
  const [tries, setTries] = useState(0);
  const notice = useNotice();
  const send = async () => {
    setBusy(true);
    await answered();
    setBusy(false);
    setTries(tries + 1);
    setRefused(REFUSALS[tries] ?? null);
    if (tries > 1) notice('Password changed');
  };
  return (
    <form
      data-sample='refused-form'
      className='flex flex-col gap-4'
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy) void send();
      }}
    >
      <PasswordField
        label='Current password'
        autoComplete='current-password'
        value={password}
        onChange={(event) => {
          setPassword(event.target.value);
          setRefused(null);
        }}
        busy={busy}
        refused={refused === 'password'}
        error={refused === 'password' ? WRONG_PASSWORD : undefined}
        errorRoom={PASSWORD_ROOM}
      />
      <CodeField
        label={AUTHENTICATOR}
        offersBackupCode
        value={code}
        onValueChange={(next) => {
          setCode(next);
          setRefused(null);
        }}
        busy={busy}
        refused={refused === 'code'}
        error={refused === 'code' ? WRONG_CODE : undefined}
        errorRoom={CODE_ROOM}
      />
      <Button type='submit' busy={busy} busyLabel='Checking…'>
        Continue
      </Button>
    </form>
  );
}

function FieldParts() {
  return (
    <Specimens>
      <Specimen state='Text, with a line under it'>
        <div data-sample='field-hint'>
          <TextField
            label='Name'
            hint='Your bank does not see this name.'
            defaultValue='Everyday account'
          />
        </div>
      </Specimen>
      <Specimen state='Text, the line under it gives way'>
        <div data-sample='field-hint-error'>
          <TextField
            label='Name'
            hint='Your bank does not see this name.'
            error='Use 100 characters or fewer.'
            defaultValue='Everyday account'
          />
        </div>
      </Specimen>
      <Specimen state='Text, saving'>
        <TextField label='Name' hint='Up to 100 characters.' busy defaultValue='Everyday account' />
      </Specimen>
      <Specimen state='Password, empty'>
        <div data-sample='password'>
          <PasswordField
            label='New password'
            autoComplete='new-password'
            hint='Use at least 8 characters.'
          />
        </div>
      </Specimen>
      <Specimen state='Password, with an action on its label'>
        <div data-sample='password-action'>
          <PasswordField
            label='Password'
            labelAction={<Button variant='text'>Forgot your password?</Button>}
            autoComplete='current-password'
            defaultValue='example-password'
            errorRoom={PASSWORD_ROOM}
          />
        </div>
      </Specimen>
      <Specimen state='Password, focus'>
        <Forced sample='password-focus'>
          <PasswordField
            label='Password'
            autoComplete='current-password'
            defaultValue='example-password'
          />
        </Forced>
      </Specimen>
      <Specimen state='Password, refused'>
        <div data-sample='password-error'>
          <PasswordField
            label='Password'
            autoComplete='current-password'
            defaultValue='example-password'
            error={WRONG_PASSWORD}
            errorRoom={PASSWORD_ROOM}
          />
        </div>
      </Specimen>
      <Specimen state='Password, disabled'>
        <div data-sample='password-disabled'>
          <PasswordField
            label='Password'
            autoComplete='current-password'
            disabled
            defaultValue='example-password'
          />
        </div>
      </Specimen>
      <Specimen state='Password, sending'>
        <div data-sample='password-busy'>
          <PasswordField
            label='Password'
            autoComplete='current-password'
            busy
            defaultValue='example-password'
          />
        </div>
      </Specimen>
      <CodeSpecimens />
      <Specimen state='Text to copy'>
        <div data-sample='copy'>
          <CopyField label='Access token' value='wisp_example_token_0123456789abcdef0123456789' />
        </div>
      </Specimen>
      <Specimen state='Text to copy, focus'>
        <Forced sample='copy-focus'>
          <CopyField
            label='Access token'
            hint='Shown only once.'
            copyLabel='Copy token'
            value='wisp_example_token_0123456789abcdef0123456789'
          />
        </Forced>
      </Specimen>
      <Specimen state='Amount, empty'>
        <div data-sample='amount'>
          <AmountField
            label='Balance of Everyday account today'
            hint='Earlier balances are worked out from your transactions.'
            currency='EUR'
          />
        </div>
      </Specimen>
      <Specimen state='Amount, focus'>
        <Forced sample='amount-focus'>
          <AmountField label='Balance' currency='EUR' defaultValue='1234.56' />
        </Forced>
      </Specimen>
      <Specimen state='Amount, wrong'>
        <div data-sample='amount-error'>
          <AmountField
            label='Balance'
            hint='For example 1234.56.'
            currency='EUR'
            defaultValue='about 1200'
            error='Enter an amount, for example 1234.56.'
          />
        </div>
      </Specimen>
      <Specimen state='Amount, disabled'>
        <AmountField label='Balance' currency='EUR' disabled defaultValue='1234.56' />
      </Specimen>
      <Specimen state='Amount, saving, long label'>
        <AmountField label={LONG_NAME} currency='EUR' busy defaultValue='1234567890.12' />
      </Specimen>
    </Specimens>
  );
}

function CodeSpecimens() {
  const [code, setCode] = useState('');
  return (
    <>
      <Specimen state='Login code, empty'>
        <div data-sample='code'>
          <CodeField
            label={AUTHENTICATOR}
            offersBackupCode
            value={code}
            onValueChange={setCode}
            errorRoom={CODE_ROOM}
          />
        </div>
      </Specimen>
      <Specimen state='Email code, focus'>
        <Forced sample='code-focus'>
          <CodeField label='Code from the email' value='123456' onValueChange={nothing} />
        </Forced>
      </Specimen>
      <Specimen state='Login code, refused'>
        <div data-sample='code-error'>
          <CodeField
            label={AUTHENTICATOR}
            offersBackupCode
            value='123456'
            onValueChange={nothing}
            error={WRONG_CODE}
            errorRoom={CODE_ROOM}
          />
        </div>
      </Specimen>
      <Specimen state='Login code, disabled'>
        <CodeField
          label={AUTHENTICATOR}
          offersBackupCode
          disabled
          value='123456'
          onValueChange={nothing}
        />
      </Specimen>
      <Specimen state='Login code, sending'>
        <CodeField
          label={AUTHENTICATOR}
          offersBackupCode
          busy
          value='123456'
          onValueChange={nothing}
        />
      </Specimen>
    </>
  );
}

const LIFETIMES = [
  {value: '30', label: '30 days'},
  {value: '90', label: '90 days'},
  {value: '365', label: '1 year'},
  {value: 'never', label: 'Until you revoke it', startsGroup: true},
];
const REMINDER_DAYS = [
  {value: '0', label: 'On the day'},
  {value: '1', label: '1 day before'},
  {value: '3', label: '3 days before'},
];
const CURRENCIES = [
  ...['EUR Euro', 'GBP British Pound'].map((label) => ({label, group: 'Your accounts'})),
  ...[
    'AUD Australian Dollar',
    'CAD Canadian Dollar',
    'CHF Swiss Franc',
    'CZK Czech Koruna',
    'DKK Danish Krone',
    'HUF Hungarian Forint',
    'JPY Japanese Yen',
    'NOK Norwegian Krone',
    'PLN Polish Zloty',
    'SEK Swedish Krona',
    'USD US Dollar',
  ].map((label) => ({label, group: 'Other currencies'})),
].map((currency) => ({...currency, value: currency.label.slice(0, 3)}));
const CURRENCY_SEARCH = {
  label: 'Search by code or name',
  noMatch: 'No matching currency. Clear the search to see them all.',
};
const SAVE_ROOM = ["Couldn't save. Try again."];

function ShortSelect() {
  const [lifetime, setLifetime] = useState('90');
  return (
    <SelectField
      data-sample='select-field'
      label='Works for'
      hint='You can revoke it earlier.'
      value={lifetime}
      onValueChange={setLifetime}
      options={LIFETIMES}
    />
  );
}

function SavingSelect() {
  const [currency, setCurrency] = useState('NOK');
  const [saving, setSaving] = useState(false);
  return (
    <SelectField
      data-sample='select-field-long'
      label='Main currency'
      value={currency}
      saving={saving}
      onValueChange={(next) => {
        setSaving(true);
        void answered().then(() => {
          setCurrency(next);
          setSaving(false);
        });
      }}
      options={CURRENCIES}
      search={CURRENCY_SEARCH}
      errorRoom={SAVE_ROOM}
    />
  );
}

function SelectParts() {
  return (
    <Specimens>
      <Specimen state='A few options'>
        <ShortSelect />
      </Specimen>
      <Specimen state='Many options, saved at once'>
        <SavingSelect />
      </Specimen>
      <Specimen state='Nothing chosen'>
        <SelectField
          data-sample='select-field-empty'
          label='Country'
          placeholder='Choose a country'
          value={null}
          onValueChange={nothing}
          options={LIFETIMES}
        />
      </Specimen>
      {(['focus', 'hover', 'press'] as const).map((force) => (
        <Specimen key={force} state={{focus: 'Focus', hover: 'Hover', press: 'Pressed'}[force]}>
          <ForcedWithin
            data-sample={`select-field-${force}`}
            parts='button'
            force={force === 'press' ? 'hover press' : force}
          >
            <SelectField label='Works for' value='30' onValueChange={nothing} options={LIFETIMES} />
          </ForcedWithin>
        </Specimen>
      ))}
      <Specimen state='Saving'>
        <SelectField
          data-sample='select-field-saving'
          label='Time zone'
          value='30'
          saving
          onValueChange={nothing}
          options={LIFETIMES}
        />
      </Specimen>
      <Specimen state="Couldn't save">
        <SelectField
          data-sample='select-field-error'
          label='Time zone'
          value='30'
          error={SAVE_ROOM[0]}
          errorRoom={SAVE_ROOM}
          onValueChange={nothing}
          options={LIFETIMES}
        />
      </Specimen>
      <Specimen state='Disabled, long value'>
        <SelectField
          label='Tag'
          value='long'
          disabled
          onValueChange={nothing}
          options={[{value: 'long', label: LONG_NAME}]}
        />
      </Specimen>
      <Specimen state='Loading'>
        <SelectField
          data-sample='select-field-loading'
          label='Bank'
          placeholder='Choose a bank'
          value={null}
          onValueChange={nothing}
          options={[]}
          search={{label: 'Find a bank', noMatch: '', state: {loading: 'Loading banks'}}}
        />
      </Specimen>
      <Specimen state='Failed to load'>
        <SelectField
          data-sample='select-field-failed'
          label='Bank'
          placeholder='Choose a bank'
          value={null}
          onValueChange={nothing}
          options={[]}
          search={{
            label: 'Find a bank',
            noMatch: '',
            state: {
              failed: "Couldn't load the banks",
              failure: {error: serverError, retry: answered},
            },
          }}
        />
      </Specimen>
      <Specimen state='Offline'>
        <SelectField
          data-sample='select-field-offline'
          label='Bank'
          placeholder='Choose a bank'
          value={null}
          onValueChange={nothing}
          options={[]}
          search={{
            label: 'Find a bank',
            noMatch: '',
            state: {
              failed: "Couldn't load the banks",
              failure: {error: new NetworkError(), retry: answered},
            },
          }}
        />
      </Specimen>
      <Specimen state='No options'>
        <SelectField
          data-sample='select-field-none'
          label='Merge into'
          placeholder='Choose a tag'
          value={null}
          onValueChange={nothing}
          options={[]}
          search={{label: 'Find a tag', noMatch: 'No matching tags.', empty: 'No other tags yet.'}}
        />
      </Specimen>
      <Specimen state='As text in a row'>
        <TextSelect />
      </Specimen>
      <Specimen state='As text, a value that is not in the list'>
        <SelectField
          look='text'
          label='Reminder'
          shown='Different days'
          value={null}
          error={SAVE_ROOM[0]}
          errorRoom={SAVE_ROOM}
          onValueChange={nothing}
          options={REMINDER_DAYS}
        />
      </Specimen>
    </Specimens>
  );
}

function TextSelect() {
  const [day, setDay] = useState('1');
  return (
    <SelectField
      data-sample='select-text'
      look='text'
      label='Reminder'
      value={day}
      onValueChange={setDay}
      options={REMINDER_DAYS}
      errorRoom={SAVE_ROOM}
    />
  );
}

const REMOVAL: ChoiceRow<'keep' | 'delete'>[] = [
  {
    value: 'keep',
    title: 'Keep accounts and history',
    detail: 'Syncing stops. You can add statement files.',
  },
  {
    value: 'delete',
    title: 'Delete everything',
    detail: "Deletes 1,240 transactions. This can't be undone.",
  },
];
const ACCOUNTS: ChoiceRow<string>[] = [
  {
    value: 'everyday',
    title: 'Everyday account',
    detail: 'Example Bank · Synced',
    mark: <Mark size='choice' icon={<Landmark />} />,
  },
  {
    value: 'savings',
    title: LONG_NAME,
    detail: UNBROKEN,
    mark: <Mark size='choice' icon={<PiggyBank />} />,
  },
];

function ChoiceParts() {
  const [removal, setRemoval] = useState<'keep' | 'delete'>('keep');
  const [plain, setPlain] = useState<string | null>(null);
  const [account, setAccount] = useState('everyday');
  return (
    <Specimens>
      <Specimen state='A title and a second line'>
        <ChoiceRows
          data-sample='choice-rows'
          label='What happens to the accounts'
          rows={REMOVAL}
          value={removal}
          onValueChange={setRemoval}
        />
      </Specimen>
      <Specimen state='One line, nothing chosen yet'>
        <ChoiceRows
          data-sample='choice-rows-plain'
          label='Days'
          rows={[
            {value: 'month', title: 'First day of the month'},
            {value: 'salary', title: 'The day your salary arrives'},
          ]}
          value={plain}
          onValueChange={setPlain}
        />
      </Specimen>
      <Specimen state='With a mark, long text'>
        <ChoiceRows
          data-sample='choice-rows-mark'
          label='Account'
          rows={ACCOUNTS}
          value={account}
          onValueChange={setAccount}
        />
      </Specimen>
      {(['hover', 'focus', 'press'] as const).map((force) => (
        <Specimen key={force} state={{focus: 'Focus', hover: 'Hover', press: 'Pressed'}[force]}>
          <ForcedWithin
            data-sample={`choice-rows-${force}`}
            parts='button'
            force={force === 'press' ? 'hover press' : force}
          >
            <ChoiceRows
              label={`Accounts, ${force}`}
              rows={REMOVAL.slice(0, 1)}
              value={null}
              onValueChange={nothing}
            />
          </ForcedWithin>
        </Specimen>
      ))}
      <Specimen state='Sending'>
        <ChoiceRows
          data-sample='choice-rows-busy'
          label='Accounts, sending'
          rows={REMOVAL}
          value='delete'
          busy
          onValueChange={nothing}
        />
      </Specimen>
      <Specimen state='Disabled'>
        <ChoiceRows
          label='Accounts, disabled'
          rows={REMOVAL}
          value='keep'
          disabled
          onValueChange={nothing}
        />
      </Specimen>
    </Specimens>
  );
}

const LOGIN_FAILED: FormMessageContent = {
  kind: 'failure',
  text: "Couldn't log in. Try again in a moment.",
};
const LOGIN_ROOM = [LOGIN_FAILED];

function MessageDemo() {
  const [message, setMessage] = useState<FormMessageContent | null>(null);
  return (
    <div>
      <FormMessage data-sample='form-message' message={message} room={LOGIN_ROOM} />
      <Button
        data-sample='form-message-show'
        onClick={() => setMessage(message ? null : LOGIN_FAILED)}
      >
        Log in
      </Button>
    </div>
  );
}

function MessageParts() {
  return (
    <Specimens>
      <Specimen state='Above a button, its room kept'>
        <MessageDemo />
      </Specimen>
      <Specimen state='Failure'>
        <FormMessage data-sample='form-message-failure' message={LOGIN_FAILED} />
      </Specimen>
      <Specimen state='Failure with a title and an action'>
        <FormMessage
          data-sample='form-message-action'
          message={{
            kind: 'failure',
            title: "This link doesn't work anymore",
            text: 'It works for one hour. Ask for a new one.',
            action: <Button variant='text'>Send a new link</Button>,
          }}
        />
      </Specimen>
      <Specimen state='Warning'>
        <FormMessage
          data-sample='form-message-warning'
          message={{
            kind: 'warning',
            title: 'Sign-up is closed',
            text: 'Wisp opens to new people later.',
          }}
        />
      </Specimen>
      <Specimen state='Information, long text'>
        <FormMessage
          data-sample='form-message-info'
          message={{kind: 'info', text: `${LONG_NAME} ${UNBROKEN}`}}
        />
      </Specimen>
    </Specimens>
  );
}

const HIDE_FAILED = "Couldn't save. Try again.";
const RECONNECT_FAILED = "Couldn't start. Try again in a moment.";
const NAME_FAILED = "Couldn't save the name. Try again.";
const PLACE_FAILED = "Couldn't save the place. Try again.";

function useFailsOnce(message: string, error: unknown, open: boolean) {
  const {trackOpen, attempt, inPlace, giveWay} = useFailureReport(message);
  const [busy, setBusy] = useState(false);
  const [tries, setTries] = useState(0);
  useEffect(() => trackOpen(open), [open, trackOpen]);
  const run = async () => {
    const report = attempt();
    setBusy(true);
    await answered();
    setBusy(false);
    setTries(tries + 1);
    if (tries % 2 === 1) return true;
    report(error);
    return false;
  };
  return {busy, inPlace, run, giveWay};
}

const tooMany = new HttpError(429, 'Too Many Requests', 45);

function FailingBody({open}: {open: boolean}) {
  const [hidden, setHidden] = useState(false);
  const [name, setName] = useState('Everyday account');
  const [place, setPlace] = useState('Example City');
  const hide = useFailsOnce(HIDE_FAILED, serverError, open);
  const save = useFailsOnce(NAME_FAILED, new NetworkError(), open);
  const locate = useFailsOnce(PLACE_FAILED, serverError, open);
  const reconnect = useFailsOnce(RECONNECT_FAILED, tooMany, open);
  const [day, setDay] = useState('1');
  const [currency, setCurrency] = useState('EUR');
  const remind = useFailsOnce(HIDE_FAILED, new NetworkError(false, true), open);
  return (
    <div className='flex flex-col gap-4'>
      <Switch
        data-sample='fails-switch'
        label='Hide from lists'
        detail='And from every total'
        failure={hide.inPlace}
        checked={hidden}
        onCheckedChange={(next) => {
          setHidden(next);
          void hide.run().then((saved) => !saved && setHidden(!next));
        }}
      />
      <SelectField
        data-sample='fails-row'
        look='text'
        label='Reminder'
        value={day}
        saving={remind.busy}
        error={remind.inPlace.text}
        errorRoom={remind.inPlace.room}
        onValueChange={(next) => void remind.run().then((saved) => saved && setDay(next))}
        options={REMINDER_DAYS}
      />
      <SelectField
        data-sample='sheet-currency'
        look='text'
        label='Currency'
        value={currency}
        onValueChange={setCurrency}
        options={CURRENCIES}
        search={CURRENCY_SEARCH}
      />
      <TextField
        data-sample='fails-name'
        label='Name'
        hint='Your bank does not see this name.'
        value={name}
        onChange={(event) => {
          setName(event.target.value);
          save.giveWay();
        }}
        busy={save.busy}
        error={save.inPlace.text}
        errorRoom={save.inPlace.room}
      />
      <div className='flex'>
        <Button
          data-sample='fails-name-save'
          width='content'
          busy={save.busy}
          busyLabel='Saving…'
          failed={save.inPlace.text !== undefined}
          onClick={() => void save.run()}
        >
          Save
        </Button>
      </div>
      <TextField
        data-sample='fails-place'
        label='Place'
        value={place}
        onChange={(event) => setPlace(event.target.value)}
        onKeyDown={(event) => event.key === 'Enter' && void locate.run()}
        busy={locate.busy}
        error={locate.inPlace.text}
        errorRoom={locate.inPlace.room}
      />
      <p data-sample='fails-line' className='text-copy text-ink-soft'>
        <GivesWay failure={reconnect.inPlace}>
          Your bank asks you to confirm this every 180 days.
        </GivesWay>
      </p>
      <Button
        data-sample='fails-button'
        busy={reconnect.busy}
        busyLabel='Starting…'
        failed={reconnect.inPlace.text !== undefined}
        onClick={() => void reconnect.run()}
      >
        Reconnect
      </Button>
    </div>
  );
}

function FailingSheet() {
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        data-sample='fails-open'
        variant='soft'
        onClick={(event) => {
          setOpener(event.currentTarget);
          setOpen(true);
        }}
      >
        Account
      </Button>
      <Layer open={open} title='Account' opener={opener} onClose={() => setOpen(false)}>
        <FailingBody open={open} />
      </Layer>
    </>
  );
}

const REMOVE_FAILED = "Couldn't remove Everyday account. Try again.";
const HIDE_INSTEAD_FAILED = "Couldn't hide Everyday account. Try again.";

function RemovalContent({
  password,
  onPassword,
  busy,
}: {
  password: string;
  onPassword: (password: string) => void;
  busy: boolean;
}) {
  const [removal, setRemoval] = useState<'keep' | 'delete'>('keep');
  return (
    <div className='flex flex-col gap-3'>
      <FactsList facts={[['Transactions', '1,240']]} />
      <ChoiceRows
        label='What happens to the history'
        rows={REMOVAL}
        value={removal}
        busy={busy}
        onValueChange={setRemoval}
      />
      <PasswordField
        label='Password'
        autoComplete='current-password'
        value={password}
        onChange={(event) => onPassword(event.target.value)}
        busy={busy}
      />
    </div>
  );
}

function ConfirmationDemo() {
  const [open, setOpen] = useState(false);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [password, setPassword] = useState('');
  const [sent, setSent] = useState(0);
  const notice = useNotice();
  const remove = useFailsOnce(REMOVE_FAILED, serverError, open);
  const hide = useFailsOnce(HIDE_INSTEAD_FAILED, serverError, open);
  const hideFailed = hide.inPlace.text !== undefined;
  const changeOpen = (next: boolean) => {
    setOpen(next);
    if (next) setPassword('');
  };
  return (
    <>
      <Button
        data-sample='confirm-open'
        variant='soft'
        icon={<Trash2 />}
        onClick={(event) => {
          setOpener(event.currentTarget);
          changeOpen(true);
        }}
      >
        Remove account
      </Button>
      <p data-sample='confirm-sent' className='pt-2 font-text text-detail text-ink-quiet'>
        {`Sent ${sent} times`}
      </p>
      <Dialog
        open={open}
        onOpenChange={changeOpen}
        returnTo={() => opener}
        negative
        title='Remove Everyday account?'
        detail='Choose what happens to its transactions.'
        note='Imports shared with another account stay.'
        confirm='Remove account'
        busy={remove.busy}
        busyLabel='Removing…'
        failure={hideFailed ? hide.inPlace : remove.inPlace}
        onConfirm={async () => {
          hide.giveWay();
          setSent(sent + 1);
          if (!(await remove.run())) return;
          setOpen(false);
          notice('Everyday account removed');
        }}
        other={{
          label: 'Hide it instead',
          busyLabel: 'Hiding…',
          busy: hide.busy,
          failed: hideFailed,
          onSelect: () => {
            remove.giveWay();
            void hide.run().then((hidden) => hidden && setOpen(false));
          },
        }}
      >
        <RemovalContent password={password} onPassword={setPassword} busy={remove.busy} />
      </Dialog>
    </>
  );
}

function RevokeDemo() {
  const [open, setOpen] = useState(false);
  const revoke = useFailsOnce("Couldn't revoke the token. Try again.", serverError, open);
  return (
    <>
      <Button data-sample='revoke-open' variant='soft' onClick={() => setOpen(true)}>
        Revoke token
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        negative
        title='Revoke Example token?'
        detail='Apps that use it stop working at once.'
        confirm='Revoke token'
        cancelWhileBusy='Close'
        busy={revoke.busy}
        busyLabel='Revoking…'
        failure={revoke.inPlace}
        onConfirm={async () => {
          if (await revoke.run()) setOpen(false);
        }}
      />
    </>
  );
}

function LockedDemo() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Button data-sample='locked-open' variant='soft' onClick={() => setOpen(true)}>
        Turn on two-factor
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title='Turn on two-factor?'
        detail='You get backup codes next. They are shown once.'
        confirm='Turn on'
        staysWhileBusy
        busy={busy}
        busyLabel='Turning on…'
        onConfirm={async () => {
          setBusy(true);
          await answered();
          setBusy(false);
          setOpen(false);
        }}
      />
    </>
  );
}

function BlockedDemo() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button data-sample='blocked-open' variant='soft' onClick={() => setOpen(true)}>
        Remove bank
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        negative
        blocked
        title='Remove Example Bank?'
        detail="The bank's access ends."
        note='Example Bank is syncing. Wait until it finishes.'
        confirm='Remove bank'
        onConfirm={nothing}
      />
    </>
  );
}

export function FormParts() {
  return (
    <>
      <Chapter id='form-fields' title='Fields in forms'>
        <FieldParts />
      </Chapter>
      <Chapter id='refused' title='A form whose password, then code, is refused'>
        <RefusedForm />
      </Chapter>
      <Chapter id='select-fields' title='Select fields'>
        <SelectParts />
      </Chapter>
      <Chapter id='choice-rows' title='Choices as radio buttons'>
        <ChoiceParts />
      </Chapter>
      <Chapter id='form-messages' title='Messages in a form'>
        <MessageParts />
      </Chapter>
      <Chapter id='failures' title='Failures in a sheet and confirmations'>
        <Specimens>
          <Specimen state='A switch, fields and a button that fail once'>
            <FailingSheet />
          </Specimen>
          <Specimen state='A confirmation that fails once'>
            <ConfirmationDemo />
          </Specimen>
          <Specimen state='Cancel becomes Close while it runs'>
            <RevokeDemo />
          </Specimen>
          <Specimen state='Stays open while it runs'>
            <LockedDemo />
          </Specimen>
          <Specimen state="Can't be done now">
            <BlockedDemo />
          </Specimen>
        </Specimens>
      </Chapter>
    </>
  );
}
