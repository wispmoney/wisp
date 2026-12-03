import {Link, createFileRoute} from '@tanstack/react-router';

import {DocumentLayout} from '@/features/support/components/document-layout';
import {PageSection} from '@/features/support/components/page-section';
import {
  CONTROLLER_KVK_NUMBER,
  CONTROLLER_VAT_NUMBER,
  SUPPORT_EMAIL,
  TEXT_LINK,
} from '@/features/support/constants';
import {pageHead} from '@/utils/page-title';

/** The terms of use, open logged in or out. */
export const Route = createFileRoute('/terms')({
  component: Terms,
  head: pageHead('Terms'),
});

const support = (
  <a href={`mailto:${SUPPORT_EMAIL}`} className={TEXT_LINK}>
    {SUPPORT_EMAIL}
  </a>
);

function Terms() {
  return (
    <DocumentLayout
      current='/terms'
      title='Terms'
      intro={
        <p>
          These terms are the agreement between you and Wisp when you create an account. Wisp is a
          trade name registered with the Dutch Chamber of Commerce (KvK) under number{' '}
          {CONTROLLER_KVK_NUMBER}. Its VAT number is {CONTROLLER_VAT_NUMBER}. You can reach Wisp at{' '}
          {support}.
        </p>
      }
    >
      <PageSection title='Who can use Wisp'>
        <p>You must be 18 or older to create an account.</p>
        <p>
          An account is for one person and their own money. Keep your password to yourself, and tell
          support if you think someone else has used your account.
        </p>
      </PageSection>

      <PageSection title='What Wisp does'>
        <p>
          Wisp shows your spending and income from the statement files you import and the banks you
          connect. Bank connections run through Enable Banking, a provider registered with the
          Finnish Financial Supervisory Authority. Your bank asks for your consent itself. Wisp
          sorts transactions into categories with AI, which can get a category wrong. You can change
          any category.
        </p>
        <p>
          Wisp only reads your data. It can&apos;t move money, and nothing in it is financial, tax
          or legal advice. Check important numbers against your bank.
        </p>
        <p>
          Wisp aims to be available at all times but can&apos;t promise it. It works on the last two
          versions of Chrome, Edge, Firefox and Safari.
        </p>
      </PageSection>

      <PageSection title='Price'>
        <p>
          Wisp is free. If Wisp offers paid features, they come with their own price and terms,
          shown before you choose them. Nothing is charged unless you agree to it.
        </p>
      </PageSection>

      <PageSection title='Your data'>
        <p>
          You keep the rights to your data. You allow Wisp to store and process it only to run the
          service for you, as the{' '}
          <Link to='/privacy' className={TEXT_LINK}>
            Privacy notice
          </Link>{' '}
          says. You can export all of it or delete your account at any time in{' '}
          <Link to='/settings/data' className={TEXT_LINK}>
            Your data
          </Link>
          .
        </p>
        <p>
          Wisp&apos;s name, logo and software belong to Wisp. Its source code is public to read,
          under the license published with it.
        </p>
      </PageSection>

      <PageSection title='Fair use'>
        <p>
          Don&apos;t import data you have no right to, try to reach other accounts, overload the
          service or get around its limits. Report security problems through the channel in{' '}
          <a
            href='https://github.com/wispmoney/wisp/security'
            target='_blank'
            rel='noreferrer'
            className={TEXT_LINK}
          >
            Wisp&apos;s security policy
          </a>
          .
        </p>
      </PageSection>

      <PageSection title='Changes to Wisp'>
        <p>
          Wisp adds, improves and sometimes removes features. Before a change that makes Wisp
          clearly worse for you, such as removing a feature you use, Wisp emails you at least 30
          days ahead. You can then export your data and end the agreement.
        </p>
        <p>
          If Wisp stops, it emails you at least 60 days ahead, and you can export your data until
          the service ends.
        </p>
      </PageSection>

      <PageSection title='Closing accounts'>
        <p>
          You can end the agreement at any time by deleting your account. It ends when your account
          is deleted.
        </p>
        <p>
          An account with no visit and no import for 24 months is deleted, after two warning emails.
        </p>
        <p>
          Wisp can close an account that breaks these terms. It emails you the reason first and
          gives you a chance to reply, unless the account is a danger to other users or to the
          service.
        </p>
      </PageSection>

      <PageSection title='Liability'>
        <p>
          Wisp is liable for damage it causes on purpose or by gross negligence. Beyond that, and as
          far as the law allows, Wisp is not liable for losses from using it, such as decisions made
          on a wrong number. Your rights as a consumer under Dutch and EU law still apply, including
          your rights when the service doesn&apos;t work as described.
        </p>
      </PageSection>

      <PageSection title='Changes to these terms'>
        <p>
          Wisp emails you at least 30 days before a change to these terms that affects you. If you
          don&apos;t agree, you can delete your account before it applies.
        </p>
      </PageSection>

      <PageSection title='Complaints and disputes'>
        <p>
          Email {support} with any complaint. Wisp answers within 14 days. If that doesn&apos;t
          settle it, you can go to court as described below.
        </p>
        <p>
          Dutch law applies to these terms. If you live elsewhere in the EU, you keep the protection
          the law of your own country gives consumers. You can take a dispute to a court in the
          Netherlands or where you live. Wisp can only take you to court where you live.
        </p>
      </PageSection>

      <PageSection title='About these terms'>
        <p>
          If part of these terms turns out not to be valid, the rest still applies. These terms are
          in English.
        </p>
      </PageSection>
    </DocumentLayout>
  );
}
