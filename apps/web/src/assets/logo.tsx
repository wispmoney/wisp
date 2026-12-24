import {SVGProps} from 'react';

import {cn} from '@/utils/cn';

// eslint-disable-next-line design/tokens -- the logo's Midnight is a fixed brand colour, not a theme role
const MIDNIGHT = '#232B66';
// eslint-disable-next-line design/tokens -- Dusky appears only in the logo, as a fixed brand colour
const DUSKY = '#9E4672';
// eslint-disable-next-line design/tokens -- the reversed logo's Blush is a fixed brand colour, not a theme role
const BLUSH = '#F1CCD8';
// eslint-disable-next-line design/tokens -- Rose appears only in the reversed logo, as a fixed brand colour
const ROSE = '#D9577A';

const FIRST_BACK_STRIP = 'M84.41 202.49 114.29 202.49 140.56 53.51 110.68 53.51Z';
const SPLIT_BACK_STRIP = [
  'M178.73 202.49 208.60 202.49 226.32 102.00 196.45 102.00Z',
  'M207.38 40.00 220.07 40.00 211.21 103.00 196.27 103.00Z',
  'M224.57 40.00 237.26 40.00 226.15 103.00 211.21 103.00Z',
];
const FRONT_STRIPS = [
  'M18.74 40.00 64.74 40.00 111.90 216.00 65.90 216.00Z',
  'M113.06 40.00 159.06 40.00 206.22 216.00 160.22 216.00Z',
];
const REVERSED_FRONT_STRIPS = [
  'M19.20 40.00 64.28 40.00 111.44 216.00 66.36 216.00Z',
  'M113.52 40.00 158.60 40.00 205.76 216.00 160.68 216.00Z',
];
const PLAIN_BACK_STRIP = 'M178.73 202.49 208.60 202.49 237.26 40.00 207.38 40.00Z';

type LogoProps = SVGProps<SVGSVGElement> & {
  split?: boolean;
  colours?: 'theme' | 'reversed' | 'single';
};

const Logo = ({split = false, colours = 'theme', ...props}: LogoProps) => {
  const backStrips = [FIRST_BACK_STRIP, ...(split ? SPLIT_BACK_STRIP : [PLAIN_BACK_STRIP])];
  return (
    <svg
      xmlns='http://www.w3.org/2000/svg'
      width='1rem'
      height='1rem'
      viewBox='18 40 220 176'
      role='img'
      aria-hidden='true'
      {...props}
    >
      {colours !== 'reversed' && (
        <g className={cn(colours === 'theme' && 'dark:hidden')}>
          {backStrips.map((d) => (
            <path
              key={d}
              fill={colours === 'single' ? 'currentColor' : DUSKY}
              opacity={colours === 'single' ? 0.55 : undefined}
              d={d}
            />
          ))}
          {FRONT_STRIPS.map((d) => (
            <path key={d} fill={colours === 'single' ? 'currentColor' : MIDNIGHT} d={d} />
          ))}
        </g>
      )}
      {colours !== 'single' && (
        <g className={cn(colours === 'theme' && 'hidden dark:inline')}>
          {backStrips.map((d) => (
            <path key={d} fill={ROSE} d={d} />
          ))}
          {REVERSED_FRONT_STRIPS.map((d) => (
            <path key={d} fill={BLUSH} d={d} />
          ))}
        </g>
      )}
    </svg>
  );
};
export default Logo;
