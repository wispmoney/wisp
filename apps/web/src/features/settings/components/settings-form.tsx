import type {ComponentProps} from 'react';

import {cn} from '@/utils/cn';

import {useSettingsFormFoot} from './use-settings-form';

export function SettingsForm({className, ...props}: ComponentProps<'form'>) {
  const {formId} = useSettingsFormFoot();
  return (
    <form id={formId} className={cn('grid grid-cols-1 gap-4', className)} noValidate {...props} />
  );
}
