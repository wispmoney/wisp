export type Change = {day: string; title: string; text: string};

export const CHANGES: Change[] = [
  {
    day: '2026-12-31',
    title: 'A new design',
    text: 'Every screen is new, on phones and desktop. Home compares this month with your usual spending. Trends covers any period. Upcoming lists the bills and income of the next 30 days.',
  },
  {
    day: '2026-12-24',
    title: 'Older Excel files',
    text: 'You can import .xls files, the older Excel format that some banks still use.',
  },
  {
    day: '2026-12-24',
    title: 'More currencies in your totals',
    text: 'Wisp also converts payments in currencies without a rate from the European Central Bank, such as the UAE dirham, into your main currency.',
  },
  {
    day: '2026-12-18',
    title: 'Card statements with a total row',
    text: 'You can import card statements in Excel that list purchases as positive amounts and end with a total.',
  },
  {
    day: '2026-12-17',
    title: 'One payment over several lines',
    text: 'You can import statement files that spread the details of one payment over several lines.',
  },
  {
    day: '2026-12-14',
    title: 'Late bills on Home',
    text: 'The amount due includes late bills. Home also says when access to one of your banks is about to end.',
  },
  {
    day: '2026-12-05',
    title: 'Colours and totals for tags',
    text: 'Give a tag a colour. See what you spent on it each month. Merge two tags into one.',
  },
  {
    day: '2026-12-03',
    title: 'Notes, tags, export and two-factor authentication',
    text: 'Add notes and tags to transactions. Export all your data. Protect your login with a code from an authenticator app. Get a monthly email reminder to add a newer statement.',
  },
  {
    day: '2026-11-27',
    title: 'Rename, hide or delete an account',
    text: 'Give an account your own name. Hide it from your lists and totals. Delete an account that came from statement files.',
  },
  {
    day: '2026-11-27',
    title: 'Leave a transaction out of totals',
    text: 'A transaction you leave out stays in your list but counts in no total.',
  },
  {
    day: '2026-11-27',
    title: 'One category for many transactions',
    text: 'Select several transactions and change their category at once.',
  },
  {
    day: '2026-11-26',
    title: 'Statement files from about 30 more banks',
    text: 'Wisp knows the files of about 30 more banks, most of them in Germany, Italy, Austria and Belgium.',
  },
];
