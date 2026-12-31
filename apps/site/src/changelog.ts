export type Change = {day: string; title: string; text: string; commit: string};

export const CHANGES: Change[] = [
  {
    day: '2026-12-31',
    title: 'A new design',
    text: 'Every screen is new, on phones and desktop. Home compares this month with your usual spending, Trends covers any period, and Upcoming lists the bills and income of the next 30 days.',
    commit: '9b1b3c404c5f253f7ee1845d678596d5374d1f3c',
  },
  {
    day: '2026-12-24',
    title: 'Older Excel files',
    text: 'You can import .xls files, the older Excel format that some banks still use.',
    commit: 'bd4d096e2e49fa4cbba33947765d1bf724460d96',
  },
  {
    day: '2026-12-24',
    title: 'More currencies in your totals',
    text: 'Payments in currencies without a rate from the European Central Bank, such as the UAE dirham, are converted into your main currency too.',
    commit: '1c64696d551fe92db262295050c7c6d75cf9704e',
  },
  {
    day: '2026-12-18',
    title: 'Card statements with a total row',
    text: 'You can import card statements in Excel that list purchases as positive amounts and end with a total.',
    commit: 'f58d84eab3a0441c97c050076dd3089e128bf36d',
  },
  {
    day: '2026-12-17',
    title: 'One payment over several lines',
    text: 'You can import statement files that spread the details of one payment over several lines.',
    commit: '129ba6d79b14f942e44ef7027ae7b0633161e2e3',
  },
  {
    day: '2026-12-14',
    title: 'Late bills on Home',
    text: 'The amount due includes late bills. Home also says when access to one of your banks is about to end.',
    commit: 'd0c55b4708eb4bdd84369191e7b38fbe239dd9d2',
  },
  {
    day: '2026-12-05',
    title: 'Colours and totals for tags',
    text: 'Give a tag a colour, see what you spent on it each month, and merge two tags into one.',
    commit: 'd3febdca1f183813d9acf906a9a099187d9f0abb',
  },
  {
    day: '2026-12-03',
    title: 'Notes, tags, export and two-factor authentication',
    text: 'Add notes and tags to transactions, export all your data, protect your login with a code from an authenticator app, and get a monthly email reminder to add a newer statement.',
    commit: '52c153a1f6247210b0b71ce3013d0be2d94d4b1c',
  },
  {
    day: '2026-11-27',
    title: 'Rename, hide or delete an account',
    text: 'Give an account your own name, or hide it from your lists and totals. An account from statement files can be deleted.',
    commit: '89efff1588c41ec8392de045bc7e629a8576ec09',
  },
  {
    day: '2026-11-27',
    title: 'Leave a transaction out of totals',
    text: 'A transaction you leave out stays in your list but counts in no total.',
    commit: 'd979e870ebb1936de0a4f3d94191f1cc6132c73e',
  },
  {
    day: '2026-11-27',
    title: 'One category for many transactions',
    text: 'Select several transactions and change their category at once.',
    commit: '5cbd292bdb9bb6f9cc85cd6a89848a3540ed4c8b',
  },
  {
    day: '2026-11-26',
    title: 'Statement files from about 30 more banks',
    text: 'Wisp knows the files of about 30 more banks, most of them in Germany, Italy, Austria and Belgium.',
    commit: 'c01b92de6c7018e2ddff7494e1f9cbdd03e3a6a8',
  },
];
