import {CircleAlert} from 'lucide-react';

import {PROBLEM_LOOK, type ProblemWords} from '@/features/banking/utils/account-freshness';

export const problemLine = ({tone, label, detail}: ProblemWords) => ({
  icon: <CircleAlert className={PROBLEM_LOOK[tone]} />,
  children: (
    <>
      <span className={PROBLEM_LOOK[tone]}>{label}</span>
      {detail && `\u00a0· ${detail}`}
    </>
  ),
});
