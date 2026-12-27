import {useId} from 'react';

import type {Theme} from '@/providers/theme-context';

const LINE = 'M12 58 24 55 34 44 46 45 60 37 72 39 86 27 98 29 108 20';
const USUAL = 'M12 60 34 54 58 47 82 39 108 30';

const TONES = {
  light: {
    paper: 'fill-preview-light-paper',
    ink: 'fill-preview-light-ink',
    line: 'stroke-preview-light-action',
    dot: 'fill-preview-light-action',
    usual: 'stroke-preview-light-ink',
  },
  dark: {
    paper: 'fill-preview-dark-paper',
    ink: 'fill-preview-dark-ink',
    line: 'stroke-preview-dark-action',
    dot: 'fill-preview-dark-action',
    usual: 'stroke-preview-dark-ink',
  },
} as const;

function Home({tone}: {tone: keyof typeof TONES}) {
  const {paper, ink, line, dot, usual} = TONES[tone];
  return (
    <>
      <path data-tone={tone} d='M0 0H120V80H0Z' className={paper} />
      <rect x='12' y='11' width='34' height='5' rx='2.5' className={ink} />
      <path
        d={USUAL}
        fill='none'
        strokeWidth='1.5'
        strokeDasharray='3 3'
        opacity='.45'
        className={usual}
      />
      <path
        d={LINE}
        fill='none'
        strokeWidth='2.25'
        strokeLinejoin='round'
        strokeLinecap='round'
        className={line}
      />
      <circle cx='108' cy='20' r='3.5' className={dot} />
      <rect x='12' y='68' width='58' height='3' rx='1.5' opacity='.45' className={ink} />
    </>
  );
}

export function ThemePicture({theme}: {theme: Theme}) {
  const half = useId();
  return (
    <svg viewBox='0 0 120 80' className='block w-full'>
      {theme === 'system' ? (
        <>
          <clipPath id={half}>
            <path d='M120 0V80H0Z' />
          </clipPath>
          <Home tone='light' />
          <g clipPath={`url(#${half})`}>
            <Home tone='dark' />
          </g>
        </>
      ) : (
        <Home tone={theme} />
      )}
    </svg>
  );
}
