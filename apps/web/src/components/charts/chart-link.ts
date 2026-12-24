import type {LinkComponentProps} from '@tanstack/react-router';

export type ChartLink = Pick<LinkComponentProps<'a'>, 'to' | 'search' | 'onClick'>;
