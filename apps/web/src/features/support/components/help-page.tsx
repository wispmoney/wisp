import type {LinkProps} from '@tanstack/react-router';

import {InlineAnchor, TextLink} from '@/components/core/button';

import {OFFICIAL_ADDRESSES_ID, SUPPORTED_BROWSERS, SUPPORT_EMAIL} from '../constants';
import {useHoldBelow} from '../hooks/use-hold-below';
import {DocumentLayout, type DocumentSection} from './document-layout';
import {OfficialAddresses} from './official-addresses';
import {SupportBanner} from './support-banner';

type Answer = {
  question: string;
  answer: React.ReactNode;
  link: {label: string} & Pick<LinkProps, 'to' | 'search'>;
};

function Name({children}: {children: string}) {
  return <strong className='font-medium text-ink'>{children}</strong>;
}

const ANSWERS: Answer[] = [
  {
    question: 'How do I get my transactions in?',
    answer: (
      <>
        Download a statement file from your bank&apos;s website, then choose{' '}
        <Name>Import a file</Name> on <Name>Accounts</Name>. Choose your bank first to see where its
        website keeps the export.
      </>
    ),
    link: {label: 'Open Accounts', to: '/accounts'},
  },
  {
    question: "My file couldn't be read",
    answer: (
      <>
        Most banking apps can&apos;t export a statement, so download the file from your bank&apos;s
        website. If that file can&apos;t be read either, choose <Name>Tell us your bank</Name> in
        the import and give your bank&apos;s name, its country and the files it lets you download.
        Every request is read to decide which banks to add next, but you won&apos;t get a reply.
        Your request doesn&apos;t include your file.
      </>
    ),
    link: {label: 'Open Accounts', to: '/accounts'},
  },
  {
    question: 'A transaction has the wrong category',
    answer:
      'Open the transaction and choose the right category. Your choice is used for later payments to the same merchant.',
    link: {label: 'Open Transactions', to: '/transactions'},
  },
  {
    question: 'What are uncategorized transactions?',
    answer: (
      <>
        A transaction is uncategorized when the AI couldn&apos;t place it in a category, or when you
        import it with AI categorization off. <Name>Transactions</Name> shows how many there are,
        and each one leaves the list when you choose its category.
      </>
    ),
    link: {label: 'Show uncategorized', to: '/transactions', search: {uncategorized: true}},
  },
  {
    question: 'I forgot my password',
    answer: "Ask for a reset link. It goes to your account's email address.",
    link: {label: 'Reset your password', to: '/reset-password'},
  },
  {
    question: 'Someone else may have logged in',
    answer: (
      <>
        Change your password in <Name>Security</Name>. That logs out every other session and ends
        your access tokens. Then turn on two-factor authentication (2FA).
      </>
    ),
    link: {label: 'Open Security', to: '/settings/security'},
  },
  {
    question: "I can't get to my authenticator app",
    answer: (
      <>
        Log in with one of the backup codes you saved when you turned on two-factor authentication.
        Each code works once. Then, in <Name>Security</Name>, turn two-factor authentication off and
        on again to set it up in an app you can use. Without a backup code, email {SUPPORT_EMAIL}{' '}
        from your account&apos;s address.
      </>
    ),
    link: {label: 'Open Security', to: '/settings/security'},
  },
  {
    question: 'How do I change my email address?',
    answer: (
      <>
        Change it in <Name>Profile</Name>. A link goes to the new address, and the change takes
        effect when you open it.
      </>
    ),
    link: {label: 'Open Profile', to: '/settings/profile'},
  },
  {
    question: 'How do I stop the AI from categorizing my transactions?',
    answer: (
      <>
        In <Name>Categories</Name>, turn off <Name>Categorize with AI</Name>. Transactions you
        import afterwards stay uncategorized until you choose their category, and the categories you
        already have stay.
      </>
    ),
    link: {label: 'Open Categories', to: '/settings/categories'},
  },
  {
    question: 'How do I get a copy of my data?',
    answer: (
      <>
        Choose <Name>Export all data</Name> in <Name>Your data</Name>. You get your transactions as
        a file you can import again, and everything else your account holds.
      </>
    ),
    link: {label: 'Open Your data', to: '/settings/data'},
  },
  {
    question: 'How do I delete my account?',
    answer: (
      <>
        Choose <Name>Delete account</Name> in <Name>Your data</Name>. This ends your bank
        connections and deletes your data. The backups that still hold it are deleted within 45
        days.
      </>
    ),
    link: {label: 'Open Your data', to: '/settings/data'},
  },
];

const SECTIONS: DocumentSection[] = [
  ...ANSWERS.map(({question, answer, link: {label, ...to}}) => ({
    title: question,
    body: (
      <>
        <p>{answer}</p>
        <p>
          <TextLink {...to}>{label}</TextLink>
        </p>
      </>
    ),
  })),
  {
    title: 'Contact support',
    body: (
      <>
        <p>
          Email <InlineAnchor href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</InlineAnchor>. You
          get a reply within 3 working days.
        </p>
        <p>Wisp works in {SUPPORTED_BROWSERS}.</p>
      </>
    ),
  },
  {
    id: OFFICIAL_ADDRESSES_ID,
    title: 'Is this email or link really from Wisp?',
    body: <OfficialAddresses />,
  },
];

export function HelpPage() {
  const bannerPlace = useHoldBelow();
  return (
    <DocumentLayout
      current='/help'
      title='Help'
      intro={<p>Each answer links to the screen where you do it.</p>}
      notice={
        <div ref={bannerPlace} className='flow-root'>
          <SupportBanner className='mt-6' />
        </div>
      }
      sections={SECTIONS}
    />
  );
}
