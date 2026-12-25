import type {LucideIcon} from 'lucide-react';

import {RowList} from '@/components/core/row-list';
import {SectionHeading} from '@/components/core/section-heading';
import {TaskRow} from '@/components/core/task-row';

export type FillsIn = {icon: LucideIcon; title: string; detail: string};

const TITLE = 'What fills in here';

export function FillsInList({items}: {items: readonly FillsIn[]}) {
  return (
    <section aria-label={TITLE}>
      <SectionHeading title={TITLE} />
      <RowList columns={2}>
        {items.map(({icon: Icon, title, detail}) => (
          <li key={title}>
            <TaskRow icon={<Icon />} title={title} detail={detail} />
          </li>
        ))}
      </RowList>
    </section>
  );
}
