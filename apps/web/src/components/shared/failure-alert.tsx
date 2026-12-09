import {CloudOff} from 'lucide-react';

import {Alert, AlertDescription} from '@/components/ui/alert';

export function FailureAlert({children, className}: {children: string; className?: string}) {
  return (
    <Alert role='alert' variant='destructive' className={className}>
      <CloudOff aria-hidden='true' />
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}
