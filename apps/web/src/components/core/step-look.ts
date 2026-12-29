import {cn} from '@/utils/cn';

export type StepRibbon = 'weave' | 'edge' | 'room';

export const stepColumns = (ribbon: StepRibbon | undefined) =>
  cn('step-columns', ribbon && ribbon !== 'weave' && 'step-ends');
