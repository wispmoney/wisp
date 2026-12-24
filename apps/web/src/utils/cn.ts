import {type ClassValue, clsx} from 'clsx';
import {extendTailwindMerge} from 'tailwind-merge';

// tailwind-merge: reads an unknown `text-*` class as a colour unless told it is a font size.
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      spacing: [
        'mark',
        'dated-mark',
        'identity-mark',
        'identity-mark-wide',
        'effect-mark',
        'preview-mark',
        'bleed',
        'page-top',
        'choice',
        'choice-lines',
      ],
      text: [
        ...['page-title', 'section-title', 'card-title', 'body', 'body-small', 'label', 'caption'],
        ...[
          'total',
          'title',
          'heading',
          'subheading',
          'copy',
          'row',
          'detail',
          'message',
          'amount',
        ],
        ...['link', 'control', 'button', 'cents', 'sheet-title', 'panel-title', 'option'],
        ...[
          'choice',
          'group',
          'tab',
          'notice',
          'field',
          'field-label',
          'segment',
          'nav',
          'avatar',
          'count',
          'chip',
          'group-title',
          'group-value',
          'meta',
          'scope',
          'date',
          'cell',
          'column',
          'identity',
          'figure',
          'figure-wide',
          'property',
          'property-value',
          'target',
          'identity-meta',
          'nav-title',
          'fold',
          'effect-heading',
          'button-long',
          'effect-name',
          'effect-before',
          'effect-after',
          'bar',
          'bar-count',
          'bar-more',
          'question',
          'selection',
          'preview',
          'preview-amount',
        ],
        ...['context', 'portfolio', 'side-total', 'delta', 'axis', 'tick', 'pin', 'stat'],
      ],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
