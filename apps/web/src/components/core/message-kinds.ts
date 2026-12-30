import {CircleAlert, Info, TriangleAlert} from 'lucide-react';

export const MESSAGE_KINDS = {
  failure: {icon: CircleAlert, tone: 'text-negative', titleTone: 'text-negative', level: undefined},
  warning: {
    icon: TriangleAlert,
    tone: 'text-attention',
    titleTone: 'text-attention',
    level: 'icon-lower',
  },
  info: {icon: Info, tone: 'text-ink-quiet', titleTone: 'text-ink', level: undefined},
} as const;

export type MessageKind = keyof typeof MESSAGE_KINDS;
