import {createFileRoute} from '@tanstack/react-router';

import {AiCategorizationSetting} from '@/features/settings/components/ai-categorization-setting';
import {CategoryCounts} from '@/features/settings/components/category-counts';

export const Route = createFileRoute('/settings/categories/')({
  component: SettingsCategories,
});

function SettingsCategories() {
  return (
    <div className='space-y-10'>
      <AiCategorizationSetting />
      <CategoryCounts />
    </div>
  );
}
