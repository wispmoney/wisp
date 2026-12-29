import {cn} from '@/utils/cn';

export type StepRibbon = 'sweep' | 'edge' | 'room';

export const stepColumns = (ribbon: StepRibbon | undefined) =>
  cn('step-columns', ribbon && ribbon !== 'sweep' && 'step-ends');
