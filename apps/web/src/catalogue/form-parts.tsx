import {AUTH_ERROR_MESSAGES} from '@wisp/contracts';
import {Landmark, PiggyBank, Plug, Trash2} from 'lucide-react';
import {type ReactNode, useEffect, useRef, useState} from 'react';
import {flushSync} from 'react-dom';

import {Button, TextLink} from '@/components/core/button';
import {type ChoiceRow, ChoiceRows} from '@/components/core/choice-rows';
import {CodeBlock, CodeBlockLook} from '@/components/core/code-block';
import {CopyButton} from '@/components/core/copy-button';
import {Dialog} from '@/components/core/dialog';
import {FactsList} from '@/components/core/facts-list';
import {
  AmountField,
  CodeField,
  CopyField,
  CopyFieldLook,
  PasswordField,
  TextField,
} from '@/components/core/field';
import {FieldPair} from '@/components/core/field-pair';
import {FormMessage, type FormMessageContent} from '@/components/core/form-message';
import {
  FailureAboveButton,
  type FailureInPlace,
  FailureWidth,
  FailureWords,
  GivesWay,
} from '@/components/core/gives-way';
import {Layer} from '@/components/core/layer';
import {Mark} from '@/components/core/mark';
import {notice} from '@/components/core/notice';
import {Select} from '@/components/core/select';
import {SelectBarWaiting} from '@/components/core/select-bar';
import {SelectField} from '@/components/core/select-field';
import {Switch} from '@/components/core/switch';
import {CountryFlag} from '@/features/banking/components/country-flag';
import {BannerText} from '@/features/support/components/support-banner';
import {useFailureReport} from '@/hooks/use-failure-report';
import {currencyOptions} from '@/utils/currency-options';
import {offlineReason} from '@/utils/offline-reason';
import {HttpError, NetworkError} from '@/utils/request-errors';

import {Chapter, ForcedWithin, LONG_NAME, Specimen, Specimens, UNBROKEN} from './parts';

const CODE_LINES =
  '[mcp_servers.example]\nurl = "https://api.example.com/a-long-address-that-scrolls-inside-its-block/mcp"';
const nothing = () => undefined;
const answered = () => new Promise((resolve) => setTimeout(resolve, 800));
const serverError = new HttpError(500, 'Unavailable');

const WRONG_PASSWORD = AUTH_ERROR_MESSAGES.invalid_password;
const WRONG_CODE = AUTH_ERROR_MESSAGES.two_factor_invalid;
const WRONG_LIFETIME = 'Choose 30 days or 90 days.';
const WRONG_AMOUNTS = 'The lowest amount is above the highest.';
const NO_ANSWER = 'Choose what happens to the history.';
const refusal = (text: string, refused: boolean): FailureInPlace => ({
  text: refused ? text : undefined,
  room: [text],
});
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
  const [refused, setRefused] = useState<(typeof REFUSALS)[number] | null>(null);
  const [tries, setTries] = useState(0);
  const send = async () => {
    setBusy(true);
    await answered();
    setBusy(false);
    setTries(tries + 1);
    setRefused(REFUSALS[tries] ?? null);
    if (tries >= REFUSALS.length) notice('Password changed');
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
        failure={refusal(WRONG_PASSWORD, refused === 'password')}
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
        failure={refusal(WRONG_CODE, refused === 'code')}
      />
      <Button type='submit' busy={busy} busyLabel='Checking…'>
        Continue
      </Button>
    </form>
  );
}

function RefusedChoices() {
  const [refused, setRefused] = useState<'lifetime' | 'history' | null>(null);
  const [lifetime, setLifetime] = useState('never');
  const [history, setHistory] = useState<'keep' | 'delete' | null>(null);
  const lifetimeRef = useRef<HTMLButtonElement>(null);
  const historyRef = useRef<HTMLElement>(null);
  return (
    <form
      data-sample='refused-choices'
      className='flex flex-col gap-4'
      onSubmit={(event) => {
        event.preventDefault();
        if (lifetime === 'never') {
          flushSync(() => setRefused('lifetime'));
          lifetimeRef.current!.focus();
        } else if (history === null) {
          flushSync(() => setRefused('history'));
          historyRef.current!.focus();
        }
      }}
    >
      <SelectField
        ref={lifetimeRef}
        label='Token works for'
        value={lifetime}
        onValueChange={(next) => {
          setLifetime(next);
          setRefused(null);
        }}
        options={LIFETIMES}
        failure={refusal(WRONG_LIFETIME, refused === 'lifetime')}
      />
      <ChoiceRows
        ref={historyRef}
        label='What happens to the history'
        rows={REMOVAL}
        value={history}
        onValueChange={(next) => {
          setHistory(next);
          setRefused(null);
        }}
        failure={refusal(NO_ANSWER, refused === 'history')}
      />
      <Button type='submit'>Create token</Button>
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
            failure={refusal('Use 100 characters or fewer.', true)}
            defaultValue='Everyday account'
          />
        </div>
      </Specimen>
      <Specimen state='Text, saving'>
        <div data-sample='field-busy'>
          <TextField
            label='Name'
            hint='Up to 100 characters.'
            busy
            defaultValue='Everyday account'
          />
        </div>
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
            labelAction={
              <TextLink height='label' to='/reset-password'>
                Forgot your password?
              </TextLink>
            }
            autoComplete='current-password'
            defaultValue='example-password'
          />
        </div>
      </Specimen>
      <Specimen state='Text, its hint beside the label'>
        <div data-sample='field-hint-beside'>
          <TextField label='Name' hintBeside='As on your statement.' />
        </div>
      </Specimen>
      <Specimen state='The words of a problem, and the hidden copy that measures their width'>
        <span data-sample='failure-words' className='text-detail text-negative'>
          <FailureWords text='Fill this in.' />
        </span>
        <span data-sample='failure-width' className='relative block h-5 text-detail'>
          <FailureWidth text='Fill this in.' />
        </span>
      </Specimen>
      <Specimen state='A failure above the button that failed'>
        <div data-sample='failure-above-button'>
          <FailureAboveButton failure={{text: SAVE_FAILED, room: [SAVE_FAILED]}} />
        </div>
      </Specimen>
      <Specimen state='Password, its hint beside the label'>
        <div data-sample='password-hint-beside'>
          <PasswordField
            label='New password'
            autoComplete='new-password'
            hintBeside='Use at least 8 characters.'
          />
        </div>
      </Specimen>
      <Specimen state='Password with an action, a problem that fits beside it'>
        <div data-sample='password-action-short'>
          <PasswordField
            label='Password'
            labelAction={
              <TextLink height='label' to='/reset-password'>
                Forgot your password?
              </TextLink>
            }
            autoComplete='current-password'
            failure={{text: 'Fill this in.'}}
          />
        </div>
      </Specimen>
      <Specimen state='Password with an action, a problem that goes under the field'>
        <div data-sample='password-action-long'>
          <PasswordField
            label='Password'
            labelAction={
              <TextLink height='label' to='/reset-password'>
                Forgot your password?
              </TextLink>
            }
            autoComplete='current-password'
            failure={{text: "This password doesn't match. Check it, then try again."}}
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
      <Specimen state='Password, filled in by the browser'>
        <ForcedWithin data-sample='password-filled' parts='input' force='filled'>
          <PasswordField
            label='Password'
            autoComplete='current-password'
            defaultValue='example-password'
          />
        </ForcedWithin>
      </Specimen>
      <Specimen state='Password, refused'>
        <div data-sample='password-error'>
          <PasswordField
            label='Password'
            autoComplete='current-password'
            defaultValue='example-password'
            failure={refusal(WRONG_PASSWORD, true)}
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
          <CopyField
            label='Access token'
            copyLabel='Copy token'
            value='wisp_example_token_0123456789abcdef0123456789'
          />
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
      <Specimen state='Copied'>
        <div data-sample='copy-copied'>
          <CopyFieldLook
            label='Access token'
            value='wisp_example_token_0123456789abcdef0123456789'
            copied={true}
            refused={false}
            onCopy={nothing}
          />
        </div>
      </Specimen>
      <Specimen state="Couldn't copy">
        <div data-sample='copy-refused'>
          <CopyFieldLook
            label='Access token'
            value='wisp_example_token_0123456789abcdef0123456789'
            copied={false}
            refused={true}
            onCopy={nothing}
          />
        </div>
      </Specimen>
      <Specimen state='Copy button, before and after'>
        <div data-sample='copy-button'>
          <CopyButton copied={false} label='Copy' of='config.toml' onCopy={nothing} />
        </div>
        <div data-sample='copy-button-copied'>
          <CopyButton copied={true} onCopy={nothing} />
        </div>
      </Specimen>
      <Specimen state='Code to copy'>
        <div data-sample='code-block'>
          <CodeBlock label='Server URL' code='https://api.example.com/mcp' />
        </div>
      </Specimen>
      <Specimen state='Code to copy, longer than its block, copied'>
        <div data-sample='code-block-copied'>
          <CodeBlockLook
            label='config.toml'
            code={CODE_LINES}
            copied={true}
            refused={false}
            onCopy={nothing}
          />
        </div>
      </Specimen>
      <Specimen state="Code to copy, couldn't copy">
        <div data-sample='code-block-refused'>
          <CodeBlockLook
            label='Command'
            code={CODE_LINES}
            copied={false}
            refused={true}
            onCopy={nothing}
          />
        </div>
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
            failure={refusal('Enter an amount, for example 1234.56.', true)}
          />
        </div>
      </Specimen>
      <Specimen state='Amount, disabled'>
        <div data-sample='amount-disabled'>
          <AmountField label='Balance' currency='EUR' disabled defaultValue='1234.56' />
        </div>
      </Specimen>
      <Specimen state='Amount, saving, long label'>
        <div data-sample='amount-busy'>
          <AmountField label={LONG_NAME} currency='EUR' busy defaultValue='1234567890.12' />
        </div>
      </Specimen>
      <Specimen state='Amount, with its button beside it'>
        <div data-sample='amount-action'>
          <AmountField
            label='Balance'
            hint='Earlier balances are worked out from your transactions.'
            currency='EUR'
            defaultValue='1234.56'
            action={<Button variant='field'>Save</Button>}
          />
        </div>
      </Specimen>
      <Specimen state='Two amounts'>
        <div data-sample='amounts'>
          <FieldPair holds='amounts' failure={refusal(WRONG_AMOUNTS, false)}>
            {() => (
              <>
                <TextField label='At least' placeholder='Any' />
                <TextField label='At most' placeholder='Any' />
              </>
            )}
          </FieldPair>
        </div>
      </Specimen>
      <Specimen state='Two amounts, wrong'>
        <div data-sample='amounts-error'>
          <FieldPair holds='amounts' failure={refusal(WRONG_AMOUNTS, true)}>
            {(wrongField) => (
              <>
                <TextField label='At least' defaultValue='300' />
                <TextField label='At most' defaultValue='25' {...wrongField} />
              </>
            )}
          </FieldPair>
        </div>
      </Specimen>
      <Specimen state='Two dates'>
        <div data-sample='dates'>
          <FieldPair holds='dates' failure={refusal(WRONG_AMOUNTS, false)}>
            {() => (
              <>
                <TextField label='From' defaultValue='1 Jun 2026' />
                <TextField label='To' defaultValue='18 Jun 2026' />
              </>
            )}
          </FieldPair>
        </div>
      </Specimen>
      <Specimen state='One amount in the same place'>
        <div data-sample='amounts-one'>
          <FieldPair holds='amounts' failure={refusal(WRONG_AMOUNTS, false)}>
            {() => <TextField label='Amount' defaultValue='25' />}
          </FieldPair>
        </div>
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
            failure={refusal(WRONG_CODE, false)}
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
            failure={refusal(WRONG_CODE, true)}
          />
        </div>
      </Specimen>
      <Specimen state='Login code, disabled'>
        <div data-sample='code-disabled'>
          <CodeField
            label={AUTHENTICATOR}
            offersBackupCode
            disabled
            value='123456'
            onValueChange={nothing}
          />
        </div>
      </Specimen>
      <Specimen state='Login code, sending'>
        <div data-sample='code-busy'>
          <CodeField
            label={AUTHENTICATOR}
            offersBackupCode
            busy
            value='123456'
            onValueChange={nothing}
          />
        </div>
      </Specimen>
    </>
  );
}

const LIFETIMES = [
  {value: '30', label: '30 days'},
  {value: '90', label: '90 days'},
  {value: '365', label: '1 year'},
  {value: 'never', label: 'Until you delete it', startsGroup: true},
];
const REMINDER_DAYS = [
  {value: '0', label: 'The same day'},
  {value: '1', label: '1 day before'},
  {value: '3', label: '3 days before'},
];
const CURRENCIES = currencyOptions({
  options: [
    'EUR',
    'GBP',
    'AUD',
    'CAD',
    'CHF',
    'CZK',
    'DKK',
    'HUF',
    'JPY',
    'NOK',
    'PLN',
    'SEK',
    'USD',
    'AED',
  ],
  connectedCurrencies: ['EUR', 'GBP'],
});
const COUNTRIES = [
  {value: 'NL', label: 'Netherlands', mark: <CountryFlag code='NL' />},
  {value: 'FI', label: 'Finland', mark: <CountryFlag code='FI' />},
];
const CURRENCY_SEARCH = {
  label: 'Search by code or name',
  what: 'currency',
  help: 'Try its name or its code, such as EUR.',
};
const SAVE_FAILED = "Couldn't save. Try again.";

function ShortSelect() {
  const [lifetime, setLifetime] = useState('90');
  return (
    <div data-sample='select-field'>
      <SelectField
        label='Works for'
        hint='You can delete it earlier.'
        value={lifetime}
        onValueChange={setLifetime}
        options={LIFETIMES}
      />
    </div>
  );
}

const TOOLS = [
  {value: 'app', label: 'Example app', icon: <Plug aria-hidden />},
  {value: 'editor', label: LONG_NAME, icon: <Plug aria-hidden />},
];

function IconSelect() {
  const [tool, setTool] = useState('app');
  return (
    <div data-sample='select-field-icon'>
      <SelectField label='Your AI tool' value={tool} onValueChange={setTool} options={TOOLS} />
    </div>
  );
}

function BarSelect() {
  const [country, setCountry] = useState('NL');
  return (
    <div data-sample='select-field-bar'>
      <SelectField
        look='bar'
        label='Country of the examples'
        value={country}
        onValueChange={setCountry}
        options={COUNTRIES}
        search={{label: 'Search countries', what: 'country'}}
      />
      <div data-sample='select-bar-waiting' className='pt-3'>
        <SelectBarWaiting mark={<CountryFlag code='NL' />} words='Netherlands' />
      </div>
    </div>
  );
}

function SavingSelect() {
  const [currency, setCurrency] = useState('NOK');
  const [saving, setSaving] = useState(false);
  return (
    <div data-sample='select-field-long'>
      <SelectField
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
        failure={refusal(SAVE_FAILED, false)}
      />
    </div>
  );
}

function SelectParts() {
  return (
    <Specimens>
      <Specimen state='A few options'>
        <ShortSelect />
      </Specimen>
      <Specimen state='Options with an icon'>
        <IconSelect />
      </Specimen>
      <Specimen state='Many options, saved at once'>
        <SavingSelect />
      </Specimen>
      <Specimen state='Beside a large search field, with the mark of what is chosen'>
        <BarSelect />
      </Specimen>
      <Specimen state='Nothing chosen'>
        <div data-sample='select-field-empty'>
          <SelectField
            label='Country'
            placeholder='Choose a country'
            value={null}
            onValueChange={nothing}
            options={LIFETIMES}
          />
        </div>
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
        <div data-sample='select-field-saving'>
          <SelectField
            label='Time zone'
            value='30'
            saving
            onValueChange={nothing}
            options={LIFETIMES}
          />
        </div>
      </Specimen>
      <Specimen state="Couldn't save">
        <div data-sample='select-field-error'>
          <SelectField
            label='Time zone'
            value='30'
            failure={refusal(SAVE_FAILED, true)}
            onValueChange={nothing}
            options={LIFETIMES}
          />
        </div>
      </Specimen>
      <Specimen state='Saved with a button'>
        <div data-sample='select-field-action'>
          <SelectField
            label='Main currency'
            hint='Suggested from your recent transactions.'
            value='GBP'
            onValueChange={nothing}
            options={CURRENCIES}
            search={CURRENCY_SEARCH}
            failure={refusal(SAVE_FAILED, false)}
            action={<Button width='content-when-wide'>Use GBP</Button>}
          />
        </div>
      </Specimen>
      <Specimen state='Disabled, long value'>
        <div data-sample='select-field-disabled'>
          <SelectField
            label='Tag'
            value='long'
            disabled
            onValueChange={nothing}
            options={[{value: 'long', label: LONG_NAME}]}
          />
        </div>
      </Specimen>
      <Specimen state='Loading'>
        <div data-sample='select-field-loading'>
          <SelectField
            label='Bank'
            placeholder='Choose a bank'
            value={null}
            onValueChange={nothing}
            options={[]}
            search={{label: 'Find a bank', what: 'bank', state: {loading: 'Loading banks'}}}
          />
        </div>
      </Specimen>
      <Specimen state='Failed to load'>
        <div data-sample='select-field-failed'>
          <SelectField
            label='Bank'
            placeholder='Choose a bank'
            value={null}
            onValueChange={nothing}
            options={[]}
            search={{
              label: 'Find a bank',
              what: 'bank',
              state: {
                failed: "Couldn't load the banks",
                failure: {error: serverError, retry: answered},
              },
            }}
          />
        </div>
      </Specimen>
      <Specimen state='Offline'>
        <div data-sample='select-field-offline'>
          <SelectField
            label='Bank'
            placeholder='Choose a bank'
            value={null}
            onValueChange={nothing}
            options={[]}
            search={{
              label: 'Find a bank',
              what: 'bank',
              state: {
                failed: "Couldn't load the banks",
                failure: {error: new NetworkError(), retry: answered},
              },
            }}
          />
        </div>
      </Specimen>
      <Specimen state='No options'>
        <div data-sample='select-field-none'>
          <SelectField
            label='Merge into'
            placeholder='Choose a tag'
            value={null}
            onValueChange={nothing}
            options={[]}
            search={{
              label: 'Find a tag',
              what: 'tag',
              empty: 'No other tags yet',
            }}
          />
        </div>
      </Specimen>
      <Specimen state='As text in a row'>
        <TextSelect />
      </Specimen>
      <Specimen state='As text, saving'>
        <div data-sample='select-text-saving'>
          <SelectField
            look='text'
            label='Reminder'
            value='3'
            saving
            failure={refusal(SAVE_FAILED, false)}
            onValueChange={nothing}
            options={REMINDER_DAYS}
          />
        </div>
      </Specimen>
      <Specimen state='While its form is sent'>
        <div data-sample='select-field-busy'>
          <SelectField
            busy
            label='Reminder'
            value='3'
            onValueChange={nothing}
            options={REMINDER_DAYS}
          />
        </div>
      </Specimen>
      <Specimen state='As text, while its form is sent'>
        <div data-sample='select-text-busy'>
          <SelectField
            busy
            look='text'
            label='Reminder'
            value='3'
            onValueChange={nothing}
            options={REMINDER_DAYS}
          />
        </div>
      </Specimen>
      <Specimen state='Small, while its form is sent'>
        <div data-sample='select-locked' className='flex justify-end'>
          <Select
            locked
            label='Reminder'
            value='3'
            onValueChange={nothing}
            options={REMINDER_DAYS}
          />
        </div>
      </Specimen>
      <Specimen state='As text, the chosen option has a mark'>
        <div data-sample='select-text-mark'>
          <SelectField
            look='text'
            label='Country'
            value='NL'
            onValueChange={nothing}
            options={COUNTRIES}
            search={{label: 'Search countries', what: 'country'}}
          />
        </div>
      </Specimen>
      <Specimen state='As text, a value that is not in the list'>
        <div data-sample='select-text-shown'>
          <SelectField
            look='text'
            label='Reminder'
            shown='Different days'
            value={null}
            failure={refusal(SAVE_FAILED, true)}
            onValueChange={nothing}
            options={REMINDER_DAYS}
          />
        </div>
      </Specimen>
    </Specimens>
  );
}

function TextSelect() {
  const [day, setDay] = useState('1');
  return (
    <div data-sample='select-text'>
      <SelectField
        look='text'
        label='Reminder'
        value={day}
        onValueChange={setDay}
        options={REMINDER_DAYS}
        failure={refusal(SAVE_FAILED, false)}
      />
    </div>
  );
}

const REREAD_FAILED = "Couldn't read your file again. Try again.";
const REMOVAL: ChoiceRow<'keep' | 'delete'>[] = [
  {
    value: 'keep',
    title: 'Keep accounts and history',
    detail: 'Syncing stops. You can add statements.',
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
        <div data-sample='choice-rows'>
          <ChoiceRows
            label='What happens to the accounts'
            rows={REMOVAL}
            value={removal}
            onValueChange={setRemoval}
          />
        </div>
      </Specimen>
      <Specimen state='One line, nothing chosen yet'>
        <div data-sample='choice-rows-plain'>
          <ChoiceRows
            label='Days'
            rows={[
              {value: 'month', title: 'First day of the month'},
              {value: 'salary', title: 'The day your salary arrives'},
            ]}
            value={plain}
            onValueChange={setPlain}
          />
        </div>
      </Specimen>
      <Specimen state='A line of help'>
        <div data-sample='choice-rows-hint'>
          <ChoiceRows
            label='Is 03/04/2026 3 April or 4 March?'
            rows={[
              {value: 'month', title: '3 April 2026'},
              {value: 'salary', title: '4 March 2026'},
            ]}
            value={plain}
            onValueChange={setPlain}
            hint="If you're not sure, check your bank's statement."
            failure={{text: undefined, room: [REREAD_FAILED]}}
          />
        </div>
      </Specimen>
      <Specimen state='With a mark, long text'>
        <div data-sample='choice-rows-mark'>
          <ChoiceRows label='Account' rows={ACCOUNTS} value={account} onValueChange={setAccount} />
        </div>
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
        <div data-sample='choice-rows-busy'>
          <ChoiceRows
            label='Accounts, sending'
            rows={REMOVAL}
            value='delete'
            busy
            onValueChange={nothing}
          />
        </div>
      </Specimen>
      <Specimen state='Until its accounts are read'>
        <div data-sample='choice-rows-locked'>
          <ChoiceRows
            label='Accounts, being read'
            rows={REMOVAL}
            value='keep'
            locked
            onValueChange={nothing}
          />
        </div>
      </Specimen>
      <Specimen state='Refused'>
        <div data-sample='choice-rows-error'>
          <ChoiceRows
            label='What happens to the history'
            rows={REMOVAL}
            value={null}
            onValueChange={nothing}
            failure={refusal(NO_ANSWER, true)}
          />
        </div>
      </Specimen>
      <Specimen state='Disabled'>
        <div data-sample='choice-rows-disabled'>
          <ChoiceRows
            label='Accounts, disabled'
            rows={REMOVAL}
            value='keep'
            disabled
            onValueChange={nothing}
          />
        </div>
      </Specimen>
    </Specimens>
  );
}

const LOGIN_FAILED: FormMessageContent = {
  kind: 'failure',
  text: "Couldn't log in. Check your connection, then try again in a moment.",
};

const WRONG_PAIR: FormMessageContent = {
  kind: 'failure',
  text: AUTH_ERROR_MESSAGES.invalid_credentials,
};
const NEXT_MESSAGE = new Map([
  [null, WRONG_PAIR],
  [WRONG_PAIR, LOGIN_FAILED],
  [LOGIN_FAILED, null],
]);

function MessageDemo() {
  const [message, setMessage] = useState<FormMessageContent | null>(null);
  return (
    <div>
      <div data-sample='form-message'>
        <FormMessage message={message} />
      </div>
      <Button
        data-sample='form-message-show'
        onClick={() => setMessage(NEXT_MESSAGE.get(message) ?? null)}
      >
        Log in
      </Button>
    </div>
  );
}

function MessageParts() {
  return (
    <Specimens>
      <Specimen state='Above a button, room for one line'>
        <MessageDemo />
      </Specimen>
      <Specimen state='Failure'>
        <div data-sample='form-message-failure'>
          <FormMessage message={LOGIN_FAILED} />
        </div>
      </Specimen>
      <Specimen state='Failure with a title and an action'>
        <div data-sample='form-message-action'>
          <FormMessage
            message={{
              kind: 'failure',
              title: "This link doesn't work any more",
              text: 'It works for one hour. Ask for a new one.',
              action: <Button variant='text'>Send a new link</Button>,
            }}
          />
        </div>
      </Specimen>
      <Specimen state='Warning'>
        <div data-sample='form-message-warning'>
          <FormMessage
            message={{
              kind: 'warning',
              title: 'Sign-up is closed',
              text: 'Wisp opens to new people later.',
            }}
          />
        </div>
      </Specimen>
      <Specimen state='Information, long text'>
        <div data-sample='form-message-info'>
          <FormMessage message={{kind: 'info', text: `${LONG_NAME} ${UNBROKEN}`}} />
        </div>
      </Specimen>
    </Specimens>
  );
}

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
const tooManyForLong = new HttpError(429, 'Too Many Requests', 59 * 60);

function FailingBody({open, error}: {open: boolean; error?: HttpError}) {
  const [hidden, setHidden] = useState(false);
  const [name, setName] = useState('Everyday account');
  const [place, setPlace] = useState('Example City');
  const hide = useFailsOnce(SAVE_FAILED, error ?? serverError, open);
  const save = useFailsOnce(NAME_FAILED, error ?? new NetworkError(), open);
  const locate = useFailsOnce(PLACE_FAILED, error ?? serverError, open);
  const reconnect = useFailsOnce(RECONNECT_FAILED, error ?? tooMany, open);
  const [day, setDay] = useState('1');
  const [currency, setCurrency] = useState('EUR');
  const remind = useFailsOnce(SAVE_FAILED, error ?? new NetworkError(false, true), open);
  return (
    <div className='flex flex-col gap-4'>
      <Switch
        label='Hide from lists'
        detail='And from every total'
        failure={hide.inPlace}
        checked={hidden}
        onCheckedChange={(next) => {
          setHidden(next);
          void hide.run().then((saved) => !saved && setHidden(!next));
        }}
      />
      <div data-sample='fails-row'>
        <SelectField
          look='text'
          label='Reminder'
          value={day}
          saving={remind.busy}
          failure={remind.inPlace}
          onValueChange={(next) => void remind.run().then((saved) => saved && setDay(next))}
          options={REMINDER_DAYS}
        />
      </div>
      <div data-sample='sheet-currency'>
        <SelectField
          look='text'
          label='Currency'
          value={currency}
          onValueChange={setCurrency}
          options={CURRENCIES}
          search={CURRENCY_SEARCH}
        />
      </div>
      <TextField
        label='Name'
        hint='Your bank does not see this name.'
        value={name}
        onChange={(event) => {
          setName(event.target.value);
          save.giveWay();
        }}
        busy={save.busy}
        failure={save.inPlace}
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
        label='Place'
        value={place}
        onChange={(event) => {
          setPlace(event.target.value);
          locate.giveWay();
        }}
        onKeyDown={(event) => event.key === 'Enter' && void locate.run()}
        busy={locate.busy}
        failure={locate.inPlace}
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

function FailingSheet({title, sample, error}: {title: string; sample: string; error?: HttpError}) {
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        data-sample={sample}
        variant='soft'
        onClick={(event) => {
          setOpener(event.currentTarget);
          setOpen(true);
        }}
      >
        {title}
      </Button>
      <Layer open={open} title={title} opener={opener} onClose={() => setOpen(false)}>
        <FailingBody open={open} error={error} />
      </Layer>
    </>
  );
}

const REMOVE_FAILED = "Couldn't delete Everyday account. Try again.";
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
  const remove = useFailsOnce(REMOVE_FAILED, serverError, open);
  const hide = useFailsOnce(HIDE_INSTEAD_FAILED, serverError, open);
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
        Delete account
      </Button>
      <p data-sample='confirm-sent' className='pt-2 font-text text-detail text-ink-quiet'>
        {`Sent ${sent} times`}
      </p>
      <Dialog
        open={open}
        onOpenChange={changeOpen}
        returnTo={() => opener}
        negative
        title='Delete Everyday account?'
        detail='Shared imports stay. Choose what happens to its transactions.'
        confirm='Delete account'
        busy={remove.busy}
        busyLabel='Deleting…'
        failure={remove.inPlace}
        onConfirm={async () => {
          hide.giveWay();
          setSent(sent + 1);
          if (!(await remove.run())) return;
          setOpen(false);
          notice('Everyday account deleted');
        }}
        other={{
          label: 'Hide it instead',
          busyLabel: 'Hiding…',
          busy: hide.busy,
          failure: hide.inPlace,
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
  const revoke = useFailsOnce("Couldn't delete the token. Try again.", serverError, open);
  return (
    <>
      <Button data-sample='revoke-open' variant='soft' onClick={() => setOpen(true)}>
        Delete token
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        negative
        title='Delete Example token?'
        detail='Apps that use it stop working at once.'
        confirm='Delete token'
        cancelWhileBusy='Close'
        busy={revoke.busy}
        busyLabel='Deleting…'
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

function RunningDemo() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button data-sample='running-open' variant='soft' onClick={() => setOpen(true)}>
        Log out other devices
      </Button>
      {open && (
        <Dialog
          open
          onOpenChange={setOpen}
          negative
          title='Log out other devices'
          detail='Log out every device except this one?'
          confirm='Log out'
          busy
          busyLabel='Logging out…'
          cancelWhileBusy='Close'
          onConfirm={nothing}
        />
      )}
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

function OfflineConfirmation() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button data-sample='offline-confirm-open' variant='soft' onClick={() => setOpen(true)}>
        Log out a device
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        negative
        title='Log out Example Phone?'
        detail='Active now'
        confirm='Log out'
        whyOff={offlineReason('log out')}
        onConfirm={nothing}
      />
    </>
  );
}

function FailedConfirmation() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button data-sample='failed-confirm-open' variant='soft' onClick={() => setOpen(true)}>
        Delete savings
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        negative
        title='Delete Savings account?'
        detail='Syncing stops. You can hide it instead.'
        confirm='Delete account'
        failure={refusal(SAVE_FAILED, true)}
        onConfirm={nothing}
        other={{label: 'Hide it instead', busyLabel: 'Hiding…', busy: false, onSelect: nothing}}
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
      <Chapter id='refused-choices' title='A form whose choices are refused'>
        <RefusedChoices />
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
      <Chapter id='support-banner' title='Support banner'>
        <Specimens>
          <Specimen state='One line'>
            <div data-sample='support-banner'>
              <BannerText>Imports are slow today.</BannerText>
            </div>
          </Specimen>
          <Specimen state='Line breaks and a long word'>
            <BannerText>{`Imports are slow today.\n\nYou can wait.\n${UNBROKEN}`}</BannerText>
          </Specimen>
        </Specimens>
      </Chapter>
      <Chapter id='failures' title='Failures in a sheet and confirmations'>
        <Specimens>
          <Specimen state='A switch, fields and a button that fail once'>
            <FailingSheet sample='fails-open' title='Account' />
          </Specimen>
          <Specimen state='The same after too many requests'>
            <FailingSheet sample='limited-open' title='Busy account' error={tooManyForLong} />
          </Specimen>
          <Specimen state='A switch that failed'>
            <Switch
              data-sample='switch-failed'
              label='Hide from lists'
              detail='And from every total'
              failure={refusal(SAVE_FAILED, true)}
              checked={false}
              onCheckedChange={nothing}
            />
          </Specimen>
          <Specimen state='A switch on its own, with room for every reason'>
            <Switch
              data-sample='switch-failure-room'
              label='Hide from lists'
              detail='And from every total'
              failure={refusal(
                "Couldn't confirm that this was saved. Check it before you try again.",
                false,
              )}
              holdsFailureRoom
              checked={false}
              onCheckedChange={nothing}
            />
          </Specimen>
          <Specimen state='A button that failed'>
            <Button data-sample='button-failed' failed busyLabel='Starting…'>
              Reconnect
            </Button>
          </Specimen>
          <Specimen state='A confirmation that fails once'>
            <ConfirmationDemo />
          </Specimen>
          <Specimen state='A confirmation while offline'>
            <OfflineConfirmation />
          </Specimen>
          <Specimen state='A confirmation that failed'>
            <FailedConfirmation />
          </Specimen>
          <Specimen state='Cancel becomes Close while it runs'>
            <RevokeDemo />
          </Specimen>
          <Specimen state='Stays open while it runs'>
            <LockedDemo />
          </Specimen>
          <Specimen state='Running, and can be closed'>
            <RunningDemo />
          </Specimen>
          <Specimen state="Can't be done now">
            <BlockedDemo />
          </Specimen>
        </Specimens>
      </Chapter>
    </>
  );
}
