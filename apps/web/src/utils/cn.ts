import {type ClassValue, clsx} from 'clsx';
import {extendTailwindMerge} from 'tailwind-merge';

// The named type styles from src/index.css are font sizes, not text colours.
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: [
        ...['page-title', 'section-title', 'card-title', 'body', 'body-small', 'label', 'caption'],
        ...['total', 'title', 'heading', 'subheading', 'copy', 'row', 'detail', 'amount'],
        ...['link', 'control', 'button', 'cents', 'sheet-title', 'panel-title', 'option'],
        ...['choice', 'group', 'tab', 'notice', 'field', 'field-label'],
      ],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
