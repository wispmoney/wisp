import {useQuery} from '@tanstack/react-query';
import {type ChangeRoute, DEMO_ERROR_MESSAGES} from '@wisp/contracts';
import {type ReactNode, type RefObject, useId, useState} from 'react';

import {Layer} from '@/components/core/layer';
import {LayerIntro} from '@/components/core/layer-intro';
import {StepMovement} from '@/components/core/step-movement';
import {DemoSignUpButton} from '@/components/shared/demo-sign-up';
import {useCurrentAccount, useLockedInDemo} from '@/hooks/use-current-account';
import {useHeldFailure} from '@/hooks/use-held-failure';

import {pendingEmailQuery} from '../api/use-pending-email-change';
import type {OpenedForm, SettingsFormName} from '../utils/settings-search';
import {CreateTokenForm} from './access-tokens/create-token-form';
import {AccountDeleteForm} from './account-delete/account-delete-form';
import {DataExportForm} from './data-export/data-export-form';
import {EmailChangeForm} from './email-change/email-change-form';
import {MonthStartForm} from './month-start-form';
import {PasswordChangeForm} from './password-change/password-change-form';
import {SettingsFormActions} from './settings-form-actions';
import {TwoFactorOffForm} from './two-factor/two-factor-off-form';
import {TwoFactorSetupForm} from './two-factor/two-factor-setup-form';
import {
  SettingsFormContext,
  SettingsFormFootContext,
  type useSettingsForms,
} from './use-settings-form';

type SettingsFormEntry = {
  title: string;
  sends: ChangeRoute;
  content: (form: OpenedForm) => ReactNode;
};

const FORMS: Record<SettingsFormName, SettingsFormEntry> = {
  'change-email': {
    title: 'Change email',
    sends: 'POST /auth/change-email/request',
    content: () => <EmailChange />,
  },
  'change-month-start': {
    title: 'Month start',
    sends: 'PATCH /accounts/me',
    content: () => <MonthStart />,
  },
  'change-password': {
    title: 'Change password',
    sends: 'POST /auth/change-password',
    content: () => <PasswordChangeForm />,
  },
  'two-factor': {
    title: 'Two-factor authentication',
    sends: 'POST /auth/two-factor/setup',
    content: () => <TwoFactorSetupForm />,
  },
  'two-factor-off': {
    title: 'Turn off two-factor authentication',
    sends: 'POST /auth/two-factor/disable',
    content: () => <TwoFactorOffForm />,
  },
  'export-data': {
    title: 'Export all data',
    sends: 'POST /data-exports',
    content: () => <DataExportForm />,
  },
  'delete-account': {
    title: 'Delete Wisp account',
    sends: 'DELETE /accounts/me',
    content: () => <AccountDeleteForm />,
  },
  'new-token': {
    title: 'New access token',
    sends: 'POST /personal-access-tokens',
    content: ({days}) => <CreateTokenForm defaultExpiresInDays={days} />,
  },
};

function EmailChange() {
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  const pendingEmail = useQuery(pendingEmailQuery);
  const failure = useHeldFailure(pendingEmail);
  return (
    currentAccount?.email && (
      <EmailChangeForm
        currentEmail={currentAccount.email}
        waitingEmail={pendingEmail.data?.email}
        checkFailure={failure}
      />
    )
  );
}

function MonthStart() {
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  return currentAccount && <MonthStartForm saved={currentAccount.monthStartDay} />;
}

function NeedsRealAccount() {
  return (
    <>
      <LayerIntro>{DEMO_ERROR_MESSAGES.needs_real_account}</LayerIntro>
      <SettingsFormActions>
        <DemoSignUpButton />
      </SettingsFormActions>
    </>
  );
}

function FormContent({form}: {form: OpenedForm}) {
  const {sends, content} = FORMS[form.form];
  return useLockedInDemo(sends) ? <NeedsRealAccount /> : content(form);
}

export function FormSheet({
  forms: {opening, form, opener, goBack, held, showsOnce},
  heading,
}: {
  forms: ReturnType<typeof useSettingsForms>;
  heading: RefObject<HTMLElement | null>;
}) {
  const [foot, setFoot] = useState<HTMLElement | null>(null);
  const formId = useId();
  if (!opening) return null;
  return (
    <Layer
      centred
      open={!opening.isOver}
      title={FORMS[opening.form.form].title}
      locked={held}
      showsOnce={showsOnce}
      onClose={form.close}
      onBack={goBack}
      opener={() => opener.current?.() ?? heading.current}
      footer={<div ref={setFoot} className='w-full' />}
    >
      <SettingsFormContext value={form}>
        <SettingsFormFootContext value={{foot, formId}}>
          <StepMovement key={opening.firstId} step={opening.form.form} place={0}>
            <div className='not-has-data-layer-intro:pt-2'>
              <FormContent form={opening.form} />
            </div>
          </StepMovement>
        </SettingsFormFootContext>
      </SettingsFormContext>
    </Layer>
  );
}
