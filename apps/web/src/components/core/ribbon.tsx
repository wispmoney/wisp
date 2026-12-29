import {useId} from 'react';

type Mix = readonly [from: string, to: string, percent: number];
type Stop = readonly [offset: number, colour: string | Mix, opacity?: string];
type Gradient = {line: readonly [number, number, number, number]; stops: readonly Stop[]};
type Look = {
  viewBox: string;
  className: string;
  gradients: Record<string, Gradient>;
  paths: readonly (readonly [gradient: string, shape: string])[];
};

const LOOKS: Record<'sweep' | 'edge', Look> = {
  sweep: {
    viewBox: '0 0 400 134',
    className: 'ribbon-sweep',
    gradients: {
      rise: {
        line: [180, 90, 326, 38],
        stops: [
          [0, 'hem'],
          [0.2, ['hem', 'back', 35]],
          [0.45, 'back'],
          [0.62, ['back', 'turn', 55]],
          [0.74, ['back', 'turn', 80]],
          [0.86, ['back', 'turn', 30]],
          [1, 'hem'],
        ],
      },
      fall: {
        line: [6, 80, 206, 104],
        stops: [
          [0, 'rose', '0'],
          [0.075, 'rose', '.16'],
          [0.15, 'rose', '.5'],
          [0.225, 'rose', '.84'],
          [0.3, 'rose'],
          [0.32, 'rose'],
          [0.389, ['rose', 'glint', 20]],
          [0.481, ['rose', 'glint', 80]],
          [0.55, 'glint'],
          [0.625, ['rose', 'glint', 80]],
          [0.725, ['rose', 'glint', 20]],
          [0.8, 'rose'],
          [1, 'back'],
        ],
      },
      return: {
        line: [280, 40, 410, 96],
        stops: [
          [0, 'rose'],
          [0.126, ['rose', 'glint', 20]],
          [0.294, ['rose', 'glint', 80]],
          [0.42, 'glint'],
          [0.534, ['rose', 'glint', 80]],
          [0.686, ['rose', 'glint', 20]],
          [0.8, 'rose'],
          [1, 'back'],
        ],
      },
    },
    paths: [
      [
        'rise',
        'M169.5 102.6C214 113 232 28 304 28C320 28 331 32 342 43C288 26 272 112 196 112C184 112.5 175 110 169.5 102.6Z',
      ],
      [
        'fall',
        'M4 96C62 97 70 56 110 56C152 56 152 112 196 112C150 112 146 72 107 72C72 72 62 99 4 96Z',
      ],
      ['return', 'M281 31C344 12 352 66 406 66V104C348 102 342 20 281 31Z'],
    ],
  },
  edge: {
    viewBox: '0 0 400 126',
    className: 'ribbon-edge',
    gradients: {
      rise: {
        line: [220, 85, 351, 32],
        stops: [
          [0, 'hem'],
          [0.4, 'back'],
          [0.73, 'turn'],
          [1, 'hem'],
        ],
      },
      fall: {
        line: [18, 72, 249, 101],
        stops: [
          [0, 'rose', 'var(--ribbon-tip, 0)'],
          [0.32, 'rose'],
          [0.56, 'glint'],
          [0.82, 'rose'],
          [1, 'back'],
        ],
      },
      return: {
        line: [302, 29, 410, 90],
        stops: [
          [0, 'rose'],
          [0.4, 'glint'],
          [0.74, 'rose'],
          [1, 'back'],
        ],
      },
    },
    paths: [
      [
        'rise',
        'M212 109C252 120 265 11 326 11C340 11 350 15 361 26C310 8 300 119 236 119C226 119 218 115 212 109Z',
      ],
      [
        'fall',
        'M0 94C69 94 76 29 126 29C179 29 190 119 236 119C188 119 169 46 122 46C75 46 69 96 0 94Z',
      ],
      ['return', 'M306 16C363 -10 367 55 405 55V92C355 90 356 4 306 16Z'],
    ],
  },
};

const named = (colour: string) => `var(--color-ribbon-${colour})`;

const stopColour = (colour: string | Mix) =>
  typeof colour === 'string'
    ? named(colour)
    : `color-mix(in srgb, ${named(colour[1])} ${colour[2]}%, ${named(colour[0])})`;

export function Ribbon({look}: {look: keyof typeof LOOKS}) {
  const id = useId();
  const {viewBox, className, gradients, paths} = LOOKS[look];
  return (
    <div aria-hidden className={className}>
      <svg viewBox={viewBox} preserveAspectRatio='none' fill='none'>
        <defs>
          {Object.entries(gradients).map(([name, {line, stops}]) => (
            <linearGradient
              key={name}
              id={`${id}${name}`}
              gradientUnits='userSpaceOnUse'
              x1={line[0]}
              y1={line[1]}
              x2={line[2]}
              y2={line[3]}
            >
              {stops.map(([offset, colour, opacity]) => (
                <stop
                  key={offset}
                  offset={offset}
                  stopColor={stopColour(colour)}
                  stopOpacity={opacity}
                />
              ))}
            </linearGradient>
          ))}
        </defs>
        {paths.map(([name, shape]) => (
          <path key={name} fill={`url(#${id}${name})`} d={shape} />
        ))}
      </svg>
    </div>
  );
}
