import {InlineAnchor, InlineLink} from '@/components/core/button';
import {SUPPORT_EMAIL} from '@/utils/support-email';

import {CONTROLLER_KVK_NUMBER, CONTROLLER_VAT_NUMBER} from '../constants';
import {DocumentLayout, type DocumentSection} from './document-layout';

const support = <InlineAnchor href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</InlineAnchor>;

const SECTIONS: DocumentSection[] = [
  {
    title: 'In short',
    body: (
      <>
        <ul>
          <li>
            Wisp stores your account and the transactions you import or sync, to show you your own
            money. It uses them for nothing else.
          </li>
          <li>
            To sort transactions into categories, Wisp sends their text to Anthropic, an AI service.
            Wisp removes email addresses, IBANs and card numbers first. Anthropic processes the text
            partly in the United States and doesn&apos;t train its models on it. You can turn this
            off.
          </li>
          <li>
            Your data stays until you delete your account, or until your account has gone unused for
            24 months.
          </li>
          <li>
            You can export or delete your data yourself in{' '}
            <InlineLink to='/settings/data'>Your data</InlineLink>, and email {support} for anything
            else.
          </li>
        </ul>
      </>
    ),
  },
  {
    title: 'Who is responsible',
    body: (
      <>
        <p>
          Wisp is a trade name registered with the Dutch Chamber of Commerce (KvK) under number{' '}
          {CONTROLLER_KVK_NUMBER}. Its VAT number is {CONTROLLER_VAT_NUMBER}. Wisp decides what
          happens to your data and is responsible for it under the GDPR. Email {support} with any
          question about your data.
        </p>
      </>
    ),
  },
  {
    title: 'What Wisp stores',
    body: (
      <>
        <p>
          You give Wisp most of this yourself: your account details and the statement files you
          import. For accounts with bank sync, your bank sends the transactions through Enable
          Banking. Wisp records the rest while you use it.
        </p>
        <ul>
          <li>
            Your account: your email address, your password as a one-way hash, your time zone and
            main currency, and whether your account has bank sync. With two-factor authentication
            on, its secret is stored encrypted and its backup codes as one-way hashes.
          </li>
          <li>
            Your money: the transactions, accounts and balances you import or sync, with their
            descriptions, payment references, and the other party&apos;s name and IBAN. Also the
            categories, notes and tags you add, the recurring payments and merchants Wisp finds, and
            the bank names you type.
          </li>
          <li>
            Your imports: the rows read from each file, a fingerprint of the file, its dates and
            totals, and the columns you confirm for files Wisp didn&apos;t know. Wisp doesn&apos;t
            keep the files themselves.
          </li>
          <li>
            Your bank connections, for accounts with bank sync: the bank&apos;s name and country, an
            encrypted reference to the access you gave, and when each sync ran.
          </li>
          <li>
            Your sessions: for each device you log in on, its IP address, browser and device, an
            approximate location worked out on Wisp&apos;s own server, and when it was last used.
            You see them in <InlineLink to='/settings/login'>Login and security</InlineLink>.
          </li>
          <li>
            Your access tokens and notifications: each token&apos;s name, dates and first
            characters, with the token itself as a one-way hash, and the address your browser gives
            for notifications.
          </li>
          <li>
            Your import reminders: for each imported account you turn one on for, its day of the
            month, when it last emailed you, and the code in its email&apos;s link that turns it
            off.
          </li>
          <li>
            Where you came from: the tag in the link you signed up through and the address of the
            site that sent you, saved once at sign-up.
          </li>
          <li>
            Counts that show whether Wisp works: the date you last opened Wisp, the date of your
            first import, and whether your account is left out of the counts.
          </li>
        </ul>
        <p>
          You need an email address and a password to have an account. Everything else is up to you,
          but Wisp can only show the money you import or sync.
        </p>
      </>
    ),
  },
  {
    title: 'People in your transactions',
    body: (
      <>
        <p>
          Your transactions name the people and companies you pay and who pay you, often with their
          IBAN. Wisp stores these details only as part of your transactions, so you can see where
          your money goes. This is your legitimate interest, and Wisp&apos;s, in showing you your
          own finances. Wisp doesn&apos;t contact these people, look them up or use their details
          for anything else. Anyone named in a Wisp user&apos;s transactions can use the rights
          below by emailing {support}.
        </p>
      </>
    ),
  },
  {
    title: 'What goes to the AI service',
    body: (
      <>
        <p>
          Wisp uses Anthropic to sort transactions into categories, to name merchants and to read
          the columns of files it doesn&apos;t know. Anthropic processes this data for Wisp, partly
          in the United States, under its commercial terms, which don&apos;t let it train its models
          on the data.
        </p>
        <ul>
          <li>
            Categorizing sends each new transaction&apos;s dates, amount, currency, kind,
            description, whether the money came in or went out, the other party&apos;s name and the
            payment reference, and the bank&apos;s name and country. If your bank gives them, the
            place and a code for the type of shop go too. It also sends some of your other
            transactions: ones at the same merchant, and ones with the same person or business,
            whether the money came in or went out. They go with their date, amount, currency and
            category. Some also go with their text and whether you or the AI chose the category. For
            the same merchant, Wisp adds how many transactions you put in each category yourself.
          </li>
          <li>
            If another merchant has a similar name, categorizing sends that name and how many
            transactions are in each category. The counts show whether you or the AI chose the
            category and whether the transactions were on the same account.
          </li>
          <li>
            Wisp first removes the email addresses, IBANs, card numbers and phone numbers it
            recognizes in the text of a transaction, and cuts a web address down to the name of the
            site. Some ways of writing a number or a web address get through. Wisp never adds your
            own name, email address or IBAN. If the text of a transaction contains your name, it is
            sent with that text.
          </li>
          <li>
            Finding merchants and their logos sends the merchant names and locations from your
            payment texts, the kind of payment and whether money came in or went out, with no
            amounts or dates. Sometimes the name is a person&apos;s, when Wisp can&apos;t tell that
            from the text. When it isn&apos;t clear that a website belongs to a merchant, the AI
            also gets the name and location with the website&apos;s address and what the website
            says about itself. When the AI can&apos;t tell a merchant from its name, it searches the
            web for the name, sometimes with the place, through Brave Search. The AI then gets the
            titles, website names and short texts of the results.
          </li>
          <li>
            Reading the columns of a file Wisp doesn&apos;t know sends its column headers and how
            many rows and columns it has. It also sends some of the file with every letter and digit
            replaced: the first, middle and last rows, the lines just above and below the table, and
            a few values from each column. Currency codes and words such as Debit, Credit or Pending
            are sent as written. Headers with a number in them, or that don&apos;t look like a
            bank&apos;s, are replaced like the rows.
          </li>
        </ul>
        <p>
          Transactions can reveal sensitive information, such as your health, religion, political
          views or union membership: a payment to a clinic, a church, a party or a union. Wisp
          doesn&apos;t look for this information and uses it for nothing but showing you your own
          money.
        </p>
        <p>
          The AI only labels your transactions. Wisp makes no decision about you with it, and you
          can change any category. You can turn AI categorization off in{' '}
          <InlineLink to='/settings/preferences'>Preferences</InlineLink>. It stops for the files
          you import afterwards, and the categories you already have stay. Finding merchants and
          reading unknown columns keep using the AI.
        </p>
      </>
    ),
  },
  {
    title: 'Why Wisp uses your data',
    body: (
      <>
        <ul>
          <li>
            To give you the service you signed up for: your account, your imports, your categories,
            bank sync and the emails you need, such as codes and security notices. This is needed
            for the agreement in the <InlineLink to='/terms'>Terms</InlineLink>.
          </li>
          <li>
            To keep accounts safe: sessions, limits on repeated requests and error reports. This is
            Wisp&apos;s legitimate interest in a secure service.
          </li>
          <li>
            To know whether Wisp works and which banks to add: the counts above, the sign-up tag and
            which banks&apos; files Wisp couldn&apos;t read. This is Wisp&apos;s legitimate interest
            in improving the service.
          </li>
        </ul>
      </>
    ),
  },
  {
    title: 'Who else receives data',
    body: (
      <>
        <p>
          These companies process data for Wisp, each under a data processing agreement and only for
          the task named.
        </p>
        <ul>
          <li>Hetzner Online, Germany: the server and the encrypted backups, in the EU.</li>
          <li>Scaleway, France: sending Wisp&apos;s emails.</li>
          <li>Anthropic Ireland, with processing in the United States: the AI tasks above.</li>
          <li>
            Bugsink, EU: error reports, with request contents, addresses, cookies and account
            details removed.
          </li>
          <li>mailbox.org, Germany: the support mailbox, for emails you send to support.</li>
          <li>
            Umami, with data stored in the EU: visit counts on the website wispmoney.com, without
            cookies. The app itself has no analytics.
          </li>
        </ul>
        <p>
          Accounts with bank sync connect to their bank through Enable Banking, Finland. Your bank
          receives your IP address and browser when you refresh a bank yourself.
        </p>
        <p>
          Notifications go through your browser&apos;s push service as encrypted messages that name
          no bank or amount. To find a merchant&apos;s logo, Wisp sends only the merchant&apos;s web
          address to logo services and to the merchant&apos;s own website.
        </p>
        <p>
          Web searches for merchant names go to Brave Software in the United States, from
          Wisp&apos;s server. A search holds the words searched for and a country, never your
          account or your IP address. Brave keeps searches for up to 90 days.
        </p>
      </>
    ),
  },
  {
    title: 'Data outside the EU',
    body: (
      <>
        <p>
          Anthropic moves the data it processes for Wisp to the United States under the European
          Commission&apos;s standard contractual clauses, which are part of Anthropic&apos;s data
          processing agreement. Email {support} for a copy. Searches sent to Brave also go to the
          United States. Your browser&apos;s push service and the logo services may also be outside
          the EU. Umami stores its visit counts in the EU, but may handle some of that data
          elsewhere. Everything else stays in the EU.
        </p>
      </>
    ),
  },
  {
    title: 'Cookies and storage on your device',
    body: (
      <>
        <ul>
          <li>
            One cookie keeps you logged in. It lasts 30 days from your last visit and ends when you
            log out.
          </li>
          <li>
            Your browser keeps a copy of your recent data for up to 24 hours, so Wisp opens offline.
            Logging out clears it.
          </li>
          <li>
            Your browser remembers choices for this device: the theme, vibration, notifications and
            which notes you closed.
          </li>
          <li>
            While you try the demo, your browser keeps a note that it has one, with the link that
            brought you to Wisp. So Wisp can say when the demo has ended, and sign-up can tell where
            you came from. It stays after the demo ends, until you sign up or log in, or log out of
            the demo or delete it.
          </li>
          <li>The app&apos;s own files are saved so it opens fast. They hold no data of yours.</li>
        </ul>
        <p>None of these track you, so Wisp asks no cookie consent.</p>
      </>
    ),
  },
  {
    title: 'How long data stays',
    body: (
      <>
        <ul>
          <li>Your data stays until you delete your account.</li>
          <li>
            An account unused for 24 months is deleted. Opening Wisp or an AI assistant reading your
            data counts as use. Wisp emails you at 23 months and again at 23 and a half months
            first.
          </li>
          <li>An account whose email address is never confirmed is deleted after 7 days.</li>
          <li>Backups are deleted within 45 days.</li>
          <li>Emails you send to support are deleted after one year.</li>
          <li>A session ends 30 days after its last use.</li>
          <li>
            Server logs, with each request&apos;s IP address, page address and browser, are deleted
            after 30 days.
          </li>
          <li>Sent emails leave Wisp&apos;s email queue after 7 days.</li>
          <li>
            Sign-up counts per IP address are kept for 24 hours, with the address stored as a
            one-way hash.
          </li>
        </ul>
        <p>
          Deleting your account deletes your data, ends your bank connections and logs out every
          session. One row without your id, email or bank data stays for the counts: where you came
          from, the weeks you signed up and first imported, and whether you came back.
        </p>
      </>
    ),
  },
  {
    title: 'How Wisp protects your data',
    body: (
      <>
        <ul>
          <li>Every connection to Wisp is encrypted.</li>
          <li>
            Passwords, access tokens and backup codes are stored as one-way hashes. Bank access and
            two-factor secrets are stored encrypted, and so are the backups kept outside the server.
          </li>
          <li>
            Each account can reach only its own data. Automated tests check this on every change.
          </li>
        </ul>
      </>
    ),
  },
  {
    title: 'Your rights',
    body: (
      <>
        <p>
          You can ask to see your data, correct it, delete it, take a copy, restrict its use or
          object to its use. Most of these you can do yourself in Settings: export your data and
          delete your account in <InlineLink to='/settings/data'>Your data</InlineLink>. For
          anything else, email {support} and Wisp answers within one month. Using these rights costs
          nothing.
        </p>
        <p>
          You can also complain to the Dutch data protection authority, the{' '}
          <InlineAnchor
            href='https://autoriteitpersoonsgegevens.nl'
            target='_blank'
            rel='noreferrer'
          >
            Autoriteit Persoonsgegevens
          </InlineAnchor>
          , or to the authority where you live.
        </p>
      </>
    ),
  },
  {
    title: 'Changes to this notice',
    body: (
      <>
        <p>
          Wisp emails you before a change that affects how your data is used. Smaller changes, such
          as clearer wording, appear on this page.
        </p>
      </>
    ),
  },
];

export function PrivacyPage() {
  return (
    <DocumentLayout
      current='/privacy'
      title='Privacy notice'
      intro={
        <p>
          This notice says what Wisp stores about you, why, who else receives it, how long it stays
          and what you can ask for. Wisp has no advertising and sells no data.
        </p>
      }
      sections={SECTIONS}
    />
  );
}
