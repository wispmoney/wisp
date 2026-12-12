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
// eslint-disable-next-line design/tokens -- the reversed wordmark is fixed white, not a theme role
const WHITE = '#FFFFFF';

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
  /** Adds the split, which blurs below 40 px. */
  split?: boolean;
  /**
   * The colours it is drawn in: the theme's own version, the reversed one for a Midnight tile in either theme, or the
   * text colour with paler back strips, as a merchant's logo looks in its category's colour.
   */
  colours?: 'theme' | 'reversed' | 'single';
};

// The Wisp symbol, copied from the masters `wisp-w-symbol.svg` and `wisp-w-symbol-small.svg` (light) and their
// `-reversed` versions (dark). The reversed front strips are thinner so they look the same weight on dark.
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

// "wisp" in Manrope ExtraBold, outlined, copied from the master `wisp-w-wordmark.svg` (`-reversed` on dark).
const WORDMARK =
  'M185.00 0.00L20.00 -541.00L153.00 -540.00L251.00 -218.00L350.50 -540.00L463.50 -540.00L563.00 -218.00L661.00 -540.00L794.00 -540.00L629.00 0.00L525.00 0.00L407.00 -352.00L289.00 0.00L185.00 0.00ZM778.00 -615.00L778.00 -735.00L914.00 -735.00L914.00 -615.00L778.00 -615.00ZM778.00 0.00L778.00 -540.00L914.00 -540.00L914.00 0.00L778.00 0.00ZM1191.00 15.00Q1089.00 15.00 1026.25 -31.25L1026.25 -31.25Q963.50 -77.50 950.00 -162.00L1089.00 -183.00Q1097.50 -145.00 1126.75 -123.50L1126.75 -123.50Q1156.00 -102.00 1201.00 -102.00Q1238.00 -102.00 1258.00 -116.25L1258.00 -116.25Q1278.00 -130.50 1278.00 -156.00Q1278.00 -172.00 1270.00 -181.75L1270.00 -181.75Q1262.00 -191.50 1234.25 -201.00L1234.25 -201.00Q1206.50 -210.50 1148.00 -226.00Q1082.00 -243.00 1042.50 -264.00L1042.50 -264.00Q1003.00 -285.00 985.50 -314.25L985.50 -314.25Q968.00 -343.50 968.00 -385.00Q968.00 -437.00 994.50 -475.25L994.50 -475.25Q1021.00 -513.50 1069.25 -534.25L1069.25 -534.25Q1117.50 -555.00 1183.00 -555.00Q1246.50 -555.00 1295.50 -535.50L1295.50 -535.50Q1344.50 -516.00 1374.75 -480.00L1374.75 -480.00Q1405.00 -444.00 1412.00 -395.00L1273.00 -370.00Q1269.50 -400.00 1247.00 -417.50L1247.00 -417.50Q1224.50 -435.00 1186.00 -438.00Q1148.50 -440.50 1125.75 -428.00L1125.75 -428.00Q1103.00 -415.50 1103.00 -392.00Q1103.00 -378.00 1112.75 -368.50L1112.75 -368.50Q1122.50 -359.00 1153.25 -349.00L1153.25 -349.00Q1184.00 -339.00 1247.00 -323.00Q1308.50 -307.00 1345.75 -285.75L1345.75 -285.75Q1383.00 -264.50 1400.00 -234.75L1400.00 -234.75Q1417.00 -205.00 1417.00 -163.00Q1417.00 -80.00 1357.00 -32.50L1357.00 -32.50Q1297.00 15.00 1191.00 15.00ZM1686.00 15.00Q1609.50 15.00 1557.00 -19.00L1557.00 240.00L1420.00 240.00L1420.00 -540.00L1540.00 -540.00L1540.00 -510.50Q1544.50 -514.00 1549.50 -517.50Q1602.00 -555.00 1679.00 -555.00Q1756.50 -555.00 1814.00 -518.00L1814.00 -518.00Q1871.50 -481.00 1903.25 -416.75L1903.25 -416.75Q1935.00 -352.50 1935.00 -270.00Q1935.00 -189.00 1903.75 -124.50L1903.75 -124.50Q1872.50 -60.00 1816.50 -22.50L1816.50 -22.50Q1760.50 15.00 1686.00 15.00ZM1664.00 -106.00Q1708.00 -106.00 1736.00 -128.00L1736.00 -128.00Q1764.00 -150.00 1777.50 -187.25L1777.50 -187.25Q1791.00 -224.50 1791.00 -270.00Q1791.00 -315.00 1777.00 -352.25L1777.00 -352.25Q1763.00 -389.50 1733.75 -411.75L1733.75 -411.75Q1704.50 -434.00 1659.00 -434.00Q1616.50 -434.00 1590.25 -413.50L1590.25 -413.50Q1564.00 -393.00 1552.00 -356.00L1552.00 -356.00Q1540.00 -319.00 1540.00 -270.00L1540.00 -270.00Q1540.00 -221.00 1552.00 -184.00L1552.00 -184.00Q1564.00 -147.00 1591.25 -126.50L1591.25 -126.50Q1618.50 -106.00 1664.00 -106.00Z';

// The horizontal lockup master (`wisp-w-lockup.svg`) in its own units: the symbol is 918.74 wide and 735 tall, centred
// in the square the symbol component draws into, and the wordmark starts 290.66 after it and runs 1915 wide, its "i"
// level with the symbol's top and its baseline on the symbol's foot.
const LOCKUP = {symbol: 918.74, height: 735, gap: 290.66, wordmark: 1915};

type WordmarkProps = SVGProps<SVGSVGElement> & {
  /** The size of the `Logo` it stands beside, in rem, so the pair keeps the lockup's proportions at any text size. */
  symbolSize: number;
};

/** The wordmark of the horizontal lockup: placed straight after a `Logo` of `symbolSize`, the pair is the master. */
export const Wordmark = ({symbolSize, style, ...props}: WordmarkProps) => {
  const scale = symbolSize / LOCKUP.symbol;
  const top = -LOCKUP.height - (LOCKUP.symbol - LOCKUP.height) / 2;
  return (
    <svg
      xmlns='http://www.w3.org/2000/svg'
      viewBox={`20 ${top} ${LOCKUP.wordmark} ${LOCKUP.symbol}`}
      overflow='visible'
      role='img'
      aria-hidden='true'
      style={{
        width: `${LOCKUP.wordmark * scale}rem`,
        height: `${symbolSize}rem`,
        marginLeft: `${LOCKUP.gap * scale}rem`,
        flexShrink: 0,
        ...style,
      }}
      {...props}
    >
      <path className='dark:hidden' fill={MIDNIGHT} d={WORDMARK} />
      <path className='hidden dark:inline' fill={WHITE} d={WORDMARK} />
    </svg>
  );
};
