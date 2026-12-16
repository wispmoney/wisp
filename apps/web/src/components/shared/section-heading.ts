/** A quiet section's heading line on the page: a muted label, with a figure or link at its end, over a hairline. */
export const SECTION_HEADING =
  'flex min-h-8 items-baseline justify-between gap-3 border-b border-border/60 pt-2 pb-1 text-body-small text-muted-foreground';

/** A row of `SectionRows` that opens something; its hover reaches past the text, which keeps the text on the heading's edges. */
export const SECTION_ROW_LINK =
  'grid min-h-15 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-md px-3 py-2 hover:wash-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring';
