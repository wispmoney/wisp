import {type ClassValue, clsx} from 'clsx';
import {extendTailwindMerge, validators} from 'tailwind-merge';

const {isAny} = validators;

// tailwind-merge: reads an unknown `text-*` or `shadow-*` class as a colour and `font-*` as a typeface.
export const AMBIGUOUS_NAMES = {
  text: [
    ...['page-title', 'section-title', 'card-title', 'body', 'body-small', 'label', 'caption'],
    ...[
      'total',
      'title',
      'title-fit',
      'title-beside-sign',
      'access-title',
      'access-intro',
      'step-count',
      'step-title',
    ],
    ...['heading', 'subheading'],
    ...['cents', 'copy', 'row', 'detail', 'message', 'message-bar', 'message-strip', 'amount'],
    ...['link', 'control', 'button', 'button-long', 'button-count', 'sheet-title', 'panel-title'],
    ...['option', 'choice', 'group', 'segment', 'notice', 'field', 'field-label', 'code'],
    ...['backup-code', 'tab', 'tab-fit', 'nav', 'nav-title', 'avatar', 'context', 'portfolio'],
    ...['side-total', 'delta', 'axis', 'tick', 'pin', 'stat', 'count', 'day', 'day-more', 'chip'],
    ...['group-title', 'group-title-fit', 'group-value', 'meta', 'scope', 'date', 'cell'],
    ...[
      'identity',
      'identity-meta',
      'figure',
      'figure-wide',
      'property',
      'property-value',
      'fold',
      'target',
    ],
    ...['effect-heading', 'effect-name', 'effect-before', 'effect-after', 'bar', 'bar-count'],
    ...['bar-more', 'question', 'preview', 'preview-amount', 'bank-mark'],
    ...['tag', 'tag-row', 'tag-choice'],
  ],
  shadow: ['float', 'dock', 'bar', 'lift', 'tab', 'notice', 'pin', 'chart-dot'],
  'font-weight': ['current'],
};

const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      ...AMBIGUOUS_NAMES,
      spacing: [isAny],
      radius: [isAny],
      ease: [isAny],
      animate: [isAny],
      blur: [isAny],
    },
    classGroups: {duration: [{duration: [isAny]}]},
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
