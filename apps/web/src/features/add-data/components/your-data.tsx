import {type ReactNode, useRef, useState} from 'react';

import {Button, InlineAnchor, InlineLink} from '@/components/core/button';
import {Layer} from '@/components/core/layer';
import {SUPPORT_EMAIL} from '@/utils/support-email';

const TITLE = 'What happens with your data';
const SOURCE_CODE = 'https://github.com/wispmoney/wisp';

const POINTS = [
  {
    title: 'What Wisp saves',
    text: "Your transactions, accounts and balances. It doesn't keep the files you import, and it never has your bank password.",
  },
  {title: "Where it's stored", text: 'In the EU.'},
  {
    title: 'What an AI service does',
    text: (
      <>
        <p>
          It sorts transactions into categories, partly in the United States. Email addresses, IBANs
          and card numbers are removed first, but a name in a payment&apos;s text is sent with it.
          The service doesn&apos;t train its models on your data. You can turn categorizing off in{' '}
          <SettingsLink to='/settings/preferences'>Preferences</SettingsLink>.
        </p>
        <p className='mt-2'>
          Finding merchants and reading unknown files still use AI. For a merchant it gets no
          amounts or dates. From a file it gets the column headings and a few rows with the contents
          masked.
        </p>
      </>
    ),
  },
  {
    title: 'How to take it or delete it',
    text: (
      <>
        You can export your data and delete your account yourself in{' '}
        <SettingsLink to='/settings/data'>Settings</SettingsLink>. Backups are deleted within 45
        days.
      </>
    ),
  },
];

function SettingsLink({
  to,
  children,
}: {
  to: '/settings/preferences' | '/settings/data';
  children: string;
}) {
  return (
    <InlineLink to={to} target='_blank'>
      {children}
    </InlineLink>
  );
}

export function YourData({
  onOpen,
  children,
}: {
  onOpen: () => void;
  children: (button: ReactNode) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  return (
    <>
      {children(
        <Button
          ref={opener}
          variant='text'
          tone='quiet'
          onClick={() => {
            onOpen();
            setOpen(true);
          }}
        >
          {TITLE}
        </Button>,
      )}
      <Layer open={open} title={TITLE} opener={() => opener.current} onClose={() => setOpen(false)}>
        <dl className='divide-y divide-rule font-text text-copy text-pretty text-ink-soft [&_dd]:mt-1 [&_dt]:text-nav-title [&_dt]:text-balance [&_dt]:text-ink [&>div]:py-3.25'>
          {POINTS.map(({title, text}) => (
            <div key={title}>
              <dt>{title}</dt>
              <dd>{text}</dd>
            </div>
          ))}
          <div>
            <dt>How to check it</dt>
            <dd>
              Wisp&apos;s{' '}
              <InlineAnchor href={SOURCE_CODE} target='_blank' rel='noreferrer'>
                code
              </InlineAnchor>{' '}
              is public to read, and every detail is in the{' '}
              <InlineLink to='/privacy' target='_blank'>
                Privacy notice
              </InlineLink>
              .
            </dd>
          </div>
        </dl>
        <p className='border-t border-rule pt-3.25 font-text text-copy text-ink-soft'>
          Questions? Write to{' '}
          <InlineAnchor href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</InlineAnchor>.
        </p>
      </Layer>
    </>
  );
}
