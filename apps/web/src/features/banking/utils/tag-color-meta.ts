import type {TagColor} from '@wisp/contracts';

export type TagColorMeta = {
  label: string;
  /** The colour for dots and inline styles: a theme variable, so it follows light and dark. */
  color: string;
  /** Sets `--tag`, which `TagDot` and `TagPill` draw with. */
  className: string;
};

export const TAG_COLOR_META: Record<TagColor, TagColorMeta> = {
  blue: {label: 'Blue', color: 'var(--color-tag-blue)', className: '[--tag:var(--color-tag-blue)]'},
  orange: {
    label: 'Orange',
    color: 'var(--color-tag-orange)',
    className: '[--tag:var(--color-tag-orange)]',
  },
  teal: {label: 'Teal', color: 'var(--color-tag-teal)', className: '[--tag:var(--color-tag-teal)]'},
  pink: {label: 'Pink', color: 'var(--color-tag-pink)', className: '[--tag:var(--color-tag-pink)]'},
  green: {
    label: 'Green',
    color: 'var(--color-tag-green)',
    className: '[--tag:var(--color-tag-green)]',
  },
  violet: {
    label: 'Violet',
    color: 'var(--color-tag-violet)',
    className: '[--tag:var(--color-tag-violet)]',
  },
  amber: {
    label: 'Amber',
    color: 'var(--color-tag-amber)',
    className: '[--tag:var(--color-tag-amber)]',
  },
  sky: {label: 'Sky', color: 'var(--color-tag-sky)', className: '[--tag:var(--color-tag-sky)]'},
};
