import {type ReactNode, type RefObject, useState} from 'react';

import {Layer} from '@/components/core/layer';
import {useCurrentAccount} from '@/hooks/use-current-account';

import type {SettingsSectionKey} from '../sections';
import type {OpenedForm, SettingsFormName, SettingsSearch} from '../utils/settings-search';
import {CreateTokenForm} from './access-tokens/create-token-form';
import {EmailChangeForm} from './email-change/email-change-form';
import {NameChangeForm} from './name-change-form';
import {PasswordChangeForm} from './password-change/password-change-form';
import {TagCreateForm, TagEditForm, TagMergeForm, TagOfForm} from './tag-settings';
import {TwoFactorSetupForm} from './two-factor/two-factor-setup-form';
import {FormsContext, type useSettingsForms} from './use-settings-form';

type SettingsFormEntry = {
  section: SettingsSectionKey;
  title: string;
  content: (form: OpenedForm) => ReactNode;
};

const FORMS: Record<SettingsFormName, SettingsFormEntry> = {
  'change-name': {section: 'profile', title: 'Change name', content: () => <NameChangeForm />},
  'change-email': {section: 'profile', title: 'Change email', content: () => <EmailChange />},
  'change-password': {
    section: 'security',
    title: 'Change password',
    content: () => <PasswordChangeForm />,
  },
  'two-factor': {
    section: 'security',
    title: 'Two-factor setup',
    content: () => <TwoFactorSetupForm />,
  },
  'new-tag': {section: 'tags', title: 'New tag', content: () => <TagCreateForm />},
  'edit-tag': {
    section: 'tags',
    title: 'Edit tag',
    content: ({tag}) => (
      <TagOfForm id={tag}>
        {(found, hasOthers) => <TagEditForm tag={found} hasOthers={hasOthers} />}
      </TagOfForm>
    ),
  },
  'merge-tag': {
    section: 'tags',
    title: 'Merge tag',
    content: ({tag}) => <TagOfForm id={tag}>{(found) => <TagMergeForm tag={found} />}</TagOfForm>,
  },
  'new-token': {
    section: 'integrations',
    title: 'New access token',
    content: ({days}) => <CreateTokenForm defaultExpiresInDays={days} />,
  },
};

function EmailChange() {
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  return currentAccount && <EmailChangeForm currentEmail={currentAccount.email} />;
}

const isOpened = (search: SettingsSearch, section: SettingsSectionKey | undefined) =>
  search.form !== undefined && FORMS[search.form].section === section;

export function FormSheet({
  section,
  forms: {search, forms, opener, held},
  heading,
}: {
  section: SettingsSectionKey | undefined;
  forms: ReturnType<typeof useSettingsForms>;
  heading: RefObject<HTMLElement | null>;
}) {
  const open = isOpened(search, section);
  const [shown, setShown] = useState<OpenedForm>();
  if (open && shown !== search) setShown(search as OpenedForm);
  if (!shown) return null;
  const {title, content} = FORMS[shown.form];
  return (
    <Layer
      centred
      open={open}
      title={title}
      locked={held}
      onClose={forms.close}
      opener={() => (opener.current?.isConnected ? opener.current : heading.current)}
    >
      <FormsContext value={forms}>
        <div key={shown.form} className='pt-2'>
          {content(shown)}
        </div>
      </FormsContext>
    </Layer>
  );
}
