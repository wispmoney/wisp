import {Megaphone} from 'lucide-react';

import {Alert, AlertTitle} from '@/components/ui/alert';

import {useSupportBanner} from '../api/use-support-banner';

/** The support banner the operator set, or nothing when none is set or it can't be read. */
export function SupportBanner({className}: {className?: string}) {
  const text = useSupportBanner().data?.text;
  if (!text) return null;
  return (
    <Alert variant='warning' role='status' data-testid='support-banner' className={className}>
      <Megaphone aria-hidden='true' />
      <AlertTitle className='font-normal whitespace-pre-line'>{text}</AlertTitle>
    </Alert>
  );
}
