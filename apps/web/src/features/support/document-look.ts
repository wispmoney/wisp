export const DOCUMENT_PAGE = 'flow-root bg-paper font-text text-ink';
export const DOCUMENT_ALONE =
  'min-h-dvh pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]';
export const DOCUMENT_HEADER = 'flex flex-wrap items-center justify-between gap-x-6';
export const DOCUMENT_HEADER_ALONE = 'pt-2.5';
export const DOCUMENT_COLUMNS =
  'mt-4 wide:mt-8 wide:grid wide:grid-cols-[minmax(--spacing(52),1fr)_minmax(0,--spacing(170))_minmax(0,1fr)] wide:gap-columns';
export const DOCUMENT_TITLE = 'font-display text-access-title text-balance wrap-anywhere';
export const DOCUMENT_LINKS = 'flex flex-wrap gap-x-6';

export type DocumentPath = '/help' | '/privacy' | '/terms';

export const DOCUMENTS: {to: DocumentPath; label: string}[] = [
  {to: '/help', label: 'Help'},
  {to: '/privacy', label: 'Privacy notice'},
  {to: '/terms', label: 'Terms'},
];
