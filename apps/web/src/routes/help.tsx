import {Link, type LinkProps, createFileRoute} from '@tanstack/react-router';

import {DocumentLayout} from '@/features/support/components/document-layout';
import {OfficialAddresses} from '@/features/support/components/official-addresses';
import {PageSection} from '@/features/support/components/page-section';
import {SupportBanner} from '@/features/support/components/support-banner';
import {OFFICIAL_ADDRESSES_ID, SUPPORT_EMAIL, TEXT_LINK} from '@/features/support/constants';
import {pageHead} from '@/utils/page-title';

type Answer = {
  question: string;
  answer: string;
  link: {label: string} & Pick<LinkProps, 'to' | 'search'>;
};

const ANSWERS: Answer[] = [
  {
    question: 'How do I get my transactions in?',
    answer:
      "Download a statement file from your bank's website, then choose Import a file on Accounts. Choose your bank first to see where its website keeps the export.",
    link: {label: 'Open Accounts', to: '/accounts'},
  },
  {
    question: "Wisp couldn't read my file",
    answer:
      "Most banking apps can't export a statement, so download the file from your bank's website. If Wisp still can't read it, choose Tell us your bank in the import. Your request doesn't include the file itself.",
    link: {label: 'Open Accounts', to: '/accounts'},
  },
  {
    question: 'A transaction has the wrong category',
    answer:
      'Open the transaction and choose the right category. Wisp uses your choice for later payments to the same merchant.',
    link: {label: 'Open Transactions', to: '/transactions'},
  },
  {
    question: 'What is To check?',
    answer:
      "To check lists the transactions the AI couldn't place in a category. Each one leaves the list when you choose its category.",
    link: {label: 'Open To check', to: '/transactions', search: {needsAttention: true}},
  },
  {
    question: 'I forgot my password',
    answer: "Ask for a reset link. It goes to your account's email address.",
    link: {label: 'Reset your password', to: '/reset-password'},
  },
  {
    question: 'Someone else may have logged in',
    answer:
      'Change your password in Security. That logs out every other session and ends your access tokens. Then turn on two-factor authentication (2FA).',
    link: {label: 'Open Security', to: '/settings/security'},
  },
  {
    question: 'I lost the phone with my authenticator app',
    answer: `Log in with one of the backup codes you saved when you turned on two-factor authentication. Each code works once. Then turn two-factor authentication off and on again in Security to move it to your new phone. Without a backup code, email ${SUPPORT_EMAIL} from your account's address.`,
    link: {label: 'Open Security', to: '/settings/security'},
  },
  {
    question: 'How do I change my email address?',
    answer:
      'Change it in Profile. Wisp sends a link to the new address, and the change takes effect when you open it.',
    link: {label: 'Open Profile', to: '/settings/profile'},
  },
  {
    question: 'How do I stop the AI from categorizing my transactions?',
    answer:
      'Turn AI categorization off in Categories. Transactions you import afterwards go to To check instead, and the categories you already have stay.',
    link: {label: 'Open Categories', to: '/settings/categories'},
  },
  {
    question: 'How do I get a copy of my data?',
    answer:
      'Choose Export all data in Your data. You get your transactions as a file you can import again, and everything else your account holds.',
    link: {label: 'Open Your data', to: '/settings/data'},
  },
  {
    question: 'How do I delete my account?',
    answer:
      'Delete it in Your data. This ends your bank connections and deletes your data. Wisp deletes the backups that still hold it within 30 days.',
    link: {label: 'Open Your data', to: '/settings/data'},
  },
];

/** Short answers that each link to the screen where the owner does it, open logged in or out. */
export const Route = createFileRoute('/help')({
  component: Help,
  head: pageHead('Help'),
});

function Help() {
  return (
    <DocumentLayout
      current='/help'
      title='Help'
      intro={<p>Each answer links to the screen in Wisp where you do it.</p>}
    >
      <SupportBanner />
      {ANSWERS.map(({question, answer, link: {label, ...to}}) => (
        <PageSection key={question} title={question}>
          <p>{answer}</p>
          <p>
            <Link {...to} className={TEXT_LINK}>
              {label}
            </Link>
          </p>
        </PageSection>
      ))}
      <PageSection title='Contact support'>
        <p>
          Email{' '}
          <a href={`mailto:${SUPPORT_EMAIL}`} className={TEXT_LINK}>
            {SUPPORT_EMAIL}
          </a>
          . Wisp replies within 3 working days.
        </p>
        <p>Wisp supports the last two versions of Chrome, Edge, Firefox and Safari.</p>
      </PageSection>
      <PageSection id={OFFICIAL_ADDRESSES_ID} title='Is this email or link really from Wisp?'>
        <OfficialAddresses />
      </PageSection>
    </DocumentLayout>
  );
}
