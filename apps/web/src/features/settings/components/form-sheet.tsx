import {useQuery} from '@tanstack/react-query';
import type {ReactNode, RefObject} from 'react';

import {Layer} from '@/components/core/layer';
import {StepMovement} from '@/components/core/step-movement';
import {useCurrentAccount} from '@/hooks/use-current-account';
import {useHeldFailure} from '@/hooks/use-held-failure';

import {pendingEmailQuery} from '../api/use-pending-email-change';
import type {OpenedForm, SettingsFormName} from '../utils/settings-search';
import {CreateTokenForm} from './access-tokens/create-token-form';
import {AccountDeleteForm} from './account-delete/account-delete-form';
import {DataExportForm} from './data-export/data-export-form';
import {EmailChangeForm} from './email-change/email-change-form';
import {MonthStartForm} from './month-start-form';
import {NameChangeForm} from './name-change-form';
import {PasswordChangeForm} from './password-change/password-change-form';
import {TagCreateForm, TagEditForm, TagMergeForm, TagOfForm} from './tag-settings';
import {TwoFactorOffForm} from './two-factor/two-factor-off-form';
import {TwoFactorSetupForm} from './two-factor/two-factor-setup-form';
import {SettingsFormContext, type useSettingsForms} from './use-settings-form';

type SettingsFormEntry = {
  title: string;
  content: (form: OpenedForm) => ReactNode;
};

const FORMS: Record<SettingsFormName, SettingsFormEntry> = {
  'change-name': {title: 'Change name', content: () => <NameChangeForm />},
  'change-email': {title: 'Change email', content: () => <EmailChange />},
  'change-month-start': {title: 'Month start', content: () => <MonthStart />},
  'change-password': {
    title: 'Change password',
    content: () => <PasswordChangeForm />,
  },
  'two-factor': {
    title: 'Two-factor setup',
    content: () => <TwoFactorSetupForm />,
  },
  'two-factor-off': {
    title: 'Turn off two-factor authentication',
    content: () => <TwoFactorOffForm />,
  },
  'export-data': {title: 'Export all data', content: () => <DataExportForm />},
  'delete-account': {title: 'Delete account', content: () => <AccountDeleteForm />},
  'new-tag': {title: 'New tag', content: () => <TagCreateForm />},
  'edit-tag': {
    title: 'Edit tag',
    content: ({tag}) => (
      <TagOfForm id={tag}>
        {(found, hasOthers) => <TagEditForm tag={found} hasOthers={hasOthers} />}
      </TagOfForm>
    ),
  },
  'merge-tag': {
    title: 'Merge tag',
    content: ({tag}) => <TagOfForm id={tag}>{(found) => <TagMergeForm tag={found} />}</TagOfForm>,
  },
  'new-token': {
    title: 'New access token',
    content: ({days}) => <CreateTokenForm defaultExpiresInDays={days} />,
  },
};

function EmailChange() {
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  const pendingEmail = useQuery(pendingEmailQuery);
  const failure = useHeldFailure(pendingEmail);
  return (
    currentAccount && (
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

export function FormSheet({
  forms: {opening, form, opener, goBack, held, showsOnce},
  heading,
}: {
  forms: ReturnType<typeof useSettingsForms>;
  heading: RefObject<HTMLElement | null>;
}) {
  if (!opening) return null;
  const {title, content} = FORMS[opening.form.form];
  return (
    <Layer
      centred
      open={!opening.isOver}
      title={title}
      locked={held}
      showsOnce={showsOnce}
      onClose={form.close}
      onBack={goBack}
      opener={() => opener.current?.() ?? heading.current}
    >
      <SettingsFormContext value={form}>
        <StepMovement
          key={opening.firstId}
          step={`${opening.form.form} ${opening.form.tag}`}
          place={opening.form.form === 'merge-tag' ? 1 : 0}
        >
          <div className='pt-2'>{content(opening.form)}</div>
        </StepMovement>
      </SettingsFormContext>
    </Layer>
  );
}
