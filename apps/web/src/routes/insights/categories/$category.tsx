import {createFileRoute} from '@tanstack/react-router';

import {CategoryPage} from '@/features/insights/components/category-page';
import {insightsSubPageSearchSchema} from '@/features/insights/types/insights-search';
import {handleAuthenticatedRedirect} from '@/utils/handle-redirect';
import {pageHead} from '@/utils/page-title';

export const Route = createFileRoute('/insights/categories/$category')({
  head: pageHead('Insights'),
  component: Category,
  validateSearch: insightsSubPageSearchSchema,
  beforeLoad: ({context, location}) => {
    handleAuthenticatedRedirect(context, location);
  },
});

function Category() {
  const {category} = Route.useParams();
  const search = Route.useSearch();
  return <CategoryPage category={category} search={search} />;
}
