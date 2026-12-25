import {RowBones} from '@/components/core/row-bones';
import {SectionHeading} from '@/components/core/section-heading';

export function StillSection({title, count}: {title: string; count: number}) {
  if (count === 0) return null;
  return (
    <section aria-label={title}>
      <SectionHeading title={title} />
      <RowBones still count={count} columns={2} />
    </section>
  );
}
