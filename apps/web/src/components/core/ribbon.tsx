import {useId} from 'react';

type Stop = readonly [offset: number, colour: string, opacity?: string];
type Gradient = {line: readonly [number, number, number, number]; stops: readonly Stop[]};
type Look = {
  viewBox: string;
  className: string;
  gradients: Record<string, Gradient>;
  paths: readonly (readonly [gradient: string, shape: string])[];
};

const LOOKS: Record<'weave' | 'edge', Look> = {
  weave: {
    viewBox: '0 0 400 134',
    className: 'ribbon-weave',
    gradients: {
      stream: {
        line: [20, 80, 221, 43],
        stops: [
          [0, 'rose', '.4'],
          [0.32, 'glint'],
          [0.64, 'rose'],
          [1, 'hem'],
        ],
      },
      under: {
        line: [152, 97, 304, 20],
        stops: [
          [0, 'hem'],
          [0.42, 'back'],
          [0.75, 'turn'],
          [1, 'hem'],
        ],
      },
      curl: {
        line: [7, 28, 186, 113],
        stops: [
          [0, 'rose', '.5'],
          [0.34, 'rose'],
          [0.59, 'glint'],
          [1, 'rose'],
        ],
      },
      turnover: {
        line: [257, 16, 413, 103],
        stops: [
          [0, 'rose'],
          [0.31, 'glint'],
          [0.73, 'rose'],
          [1, 'back'],
        ],
      },
    },
    paths: [
      [
        'stream',
        'M22 107C78 107 104 33 151 33C183 33 194 74 232 55L230 66C191 86 178 46 148 46C106 46 80 114 22 107Z',
      ],
      [
        'under',
        'M146 113C194 117 211 11 277 11C299 11 316 21 329 35C265 2 242 123 172 123C161 123 151 119 146 113Z',
      ],
      ['curl', 'M9 48C74 -9 103 113 150 113Q159 123 172 123C98 123 72 22 9 48Z'],
      ['turnover', 'M255 15C328 -8 334 75 406 67V110C323 116 315 2 255 15Z'],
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
                  stopColor={`var(--color-ribbon-${colour})`}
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
