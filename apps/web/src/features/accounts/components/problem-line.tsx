import {CircleAlert} from 'lucide-react';

import {type AccountFreshness, PROBLEM_LOOK} from '@/features/banking/utils/account-freshness';

export const problemLine = ({tone, label, detail}: AccountFreshness) => ({
  icon: <CircleAlert className={PROBLEM_LOOK[tone]} />,
  children: (
    <>
      <span className={PROBLEM_LOOK[tone]}>{label}</span>
      {detail && `\u00a0· ${detail}`}
    </>
  ),
});
