import type {CSSProperties} from 'react';

export const startsAt = (seconds: number) => ({'--at': `${seconds.toFixed(2)}s`}) as CSSProperties;
