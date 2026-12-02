import {Link, createFileRoute} from '@tanstack/react-router';

import {AuthLayout} from '@/features/auth/components/auth-layout';
import {PageSection, SupportPageLinks} from '@/features/support/components/page-section';
import {CONTROLLER_KVK_NUMBER, SUPPORT_EMAIL, TEXT_LINK} from '@/features/support/constants';
import {pageHead} from '@/utils/page-title';

/** The terms of use, open logged in or out. */
export const Route = createFileRoute('/terms')({
  component: Terms,
  head: pageHead('Terms'),
});

function Terms() {
  return (
    <AuthLayout title='Terms'>
      <div className='space-y-6'>
        <p className='text-body text-pretty'>
          These terms are the agreement between you and Wisp when you create an account. Wisp is a
          trade name registered with the Dutch Chamber of Commerce (KvK) under number{' '}
          {CONTROLLER_KVK_NUMBER}.
        </p>

        <PageSection title='Who can use Wisp'>
          <p>You must be 18 or older to create an account.</p>
          <p>
            An account is for one person and their own money. Keep your password to yourself, and
            tell support if you think someone else has used your account.
          </p>
        </PageSection>

        <PageSection title='What Wisp does'>
          <p>
            Wisp shows your spending and income from the statement files you import and the banks
            you connect. It sorts transactions into categories with AI, which can get a category
            wrong. You can change any category.
          </p>
          <p>
            Wisp only reads your data. It can&apos;t move money, and nothing in it is financial, tax
            or legal advice. Check important numbers against your bank.
          </p>
          <p>Wisp is free. Anything that costs money is offered separately, and you choose it.</p>
        </PageSection>

        <PageSection title='Your data'>
          <p>
            Your data stays yours. Wisp uses it only to run the service, as the{' '}
            <Link to='/privacy' className={TEXT_LINK}>
              Privacy notice
            </Link>{' '}
            says. You can export all of it or delete your account at any time in{' '}
            <Link to='/settings/data' className={TEXT_LINK}>
              Your data
            </Link>
            .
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
          <p>
            Wisp may close an account that breaks these terms. It tells you why by email first,
            unless the account is a danger to others.
          </p>
        </PageSection>

        <PageSection title='Availability and changes'>
          <p>
            Wisp aims to be available at all times but can&apos;t promise it. It may change features
            or limits.
          </p>
          <p>
            An account with no visit and no import for 24 months is deleted, after two warning
            emails.
          </p>
          <p>
            If Wisp stops, it emails you first, and you can export your data until the service ends.
          </p>
        </PageSection>

        <PageSection title='Liability'>
          <p>
            Wisp is liable for damage it causes on purpose or by gross negligence. Beyond that, and
            as far as Dutch law allows, Wisp is not liable for losses from using it, such as
            decisions made on a wrong number. Your rights as a consumer under Dutch and EU law stay.
          </p>
        </PageSection>

        <PageSection title='Ending the agreement'>
          <p>
            You can end it at any time by deleting your account. These terms end when your account
            is deleted.
          </p>
        </PageSection>

        <PageSection title='Changes to these terms'>
          <p>
            Wisp emails you at least 30 days before a change that affects you. If you don&apos;t
            agree, you can delete your account before it applies.
          </p>
        </PageSection>

        <PageSection title='Law and disputes'>
          <p>
            Dutch law applies. Email{' '}
            <a href={`mailto:${SUPPORT_EMAIL}`} className={TEXT_LINK}>
              {SUPPORT_EMAIL}
            </a>{' '}
            first with any complaint. A dispute goes to the competent Dutch court, unless the law
            where you live gives you the right to go to a court there.
          </p>
        </PageSection>

        <SupportPageLinks current='/terms' />
      </div>
    </AuthLayout>
  );
}
