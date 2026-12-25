import {InlineAnchor, InlineLink} from '@/components/core/button';
import {SUPPORT_EMAIL} from '@/utils/support-email';

import {CONTROLLER_KVK_NUMBER, CONTROLLER_VAT_NUMBER, SUPPORTED_BROWSERS} from '../constants';
import {DocumentLayout, type DocumentSection} from './document-layout';

const support = <InlineAnchor href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</InlineAnchor>;

const SECTIONS: DocumentSection[] = [
  {
    title: 'Who can use Wisp',
    body: (
      <>
        <p>You must be 18 or older to create an account.</p>
        <p>
          An account is for one person and their own money. Keep your password to yourself, and tell
          support if you think someone else has used your account.
        </p>
      </>
    ),
  },
  {
    title: 'What Wisp does',
    body: (
      <>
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
          Wisp aims to be available at all times but can&apos;t promise it. It works in{' '}
          {SUPPORTED_BROWSERS}.
        </p>
      </>
    ),
  },
  {
    title: 'Price',
    body: (
      <>
        <p>
          Wisp is free. If Wisp offers paid features, they come with their own price and terms,
          shown before you choose them. Nothing is charged unless you agree to it.
        </p>
      </>
    ),
  },
  {
    title: 'Your data',
    body: (
      <>
        <p>
          You keep the rights to your data. You allow Wisp to store and process it only to run the
          service for you, as the <InlineLink to='/privacy'>Privacy notice</InlineLink> says. You
          can export all of it or delete your account at any time in{' '}
          <InlineLink to='/settings/data'>Your data</InlineLink>.
        </p>
        <p>Wisp&apos;s name, logo and software belong to Wisp.</p>
      </>
    ),
  },
  {
    title: 'Fair use',
    body: (
      <>
        <p>
          Don&apos;t import data you have no right to, try to reach other accounts, overload the
          service or get around its limits. Report security problems through the channel in{' '}
          <InlineAnchor
            href='https://github.com/wispmoney/wisp/security'
            target='_blank'
            rel='noreferrer'
          >
            Wisp&apos;s security policy
          </InlineAnchor>
          .
        </p>
      </>
    ),
  },
  {
    title: 'Changes to Wisp',
    body: (
      <>
        <p>
          Wisp adds, improves and sometimes removes features. Before it removes a feature you use,
          or moves it to a paid plan, Wisp emails you first. You can then export your data and end
          the agreement.
        </p>
        <p>
          If Wisp stops, it emails you at least 30 days ahead, and you can export your data until
          the service ends.
        </p>
      </>
    ),
  },
  {
    title: 'Closing accounts',
    body: (
      <>
        <p>
          You can end the agreement at any time by deleting your account. It ends when your account
          is deleted.
        </p>
        <p>An account unused for 24 months is deleted, after two warning emails.</p>
        <p>
          Wisp can close an account that breaks these terms. It emails you the reason first and
          gives you a chance to reply, unless the account is a danger to other users or to the
          service.
        </p>
      </>
    ),
  },
  {
    title: 'Liability',
    body: (
      <>
        <p>
          Wisp is liable for damage it causes on purpose or by gross negligence. Beyond that, and as
          far as the law allows, Wisp is not liable for losses from using it, such as decisions made
          on a wrong number. Your rights as a consumer still apply, including your rights when the
          service doesn&apos;t work as described.
        </p>
      </>
    ),
  },
  {
    title: 'Changes to these terms',
    body: (
      <>
        <p>
          Wisp emails you at least 30 days before a change to these terms that affects you. If you
          don&apos;t agree, you can delete your account before it applies.
        </p>
      </>
    ),
  },
  {
    title: 'Complaints and disputes',
    body: (
      <>
        <p>
          Email {support} with any complaint. Wisp answers within 14 days. If that doesn&apos;t
          settle it, you can go to court as described below.
        </p>
        <p>
          Dutch law applies to these terms. If you live elsewhere in the EU, you keep the protection
          the law of your own country gives consumers. You can take a dispute to a court in the
          Netherlands or where you live. Wisp can only take you to court where you live.
        </p>
      </>
    ),
  },
  {
    title: 'About these terms',
    body: (
      <>
        <p>
          If part of these terms turns out not to be valid, the rest still applies. These terms are
          in English.
        </p>
      </>
    ),
  },
];

export function TermsPage() {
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
      sections={SECTIONS}
    />
  );
}
