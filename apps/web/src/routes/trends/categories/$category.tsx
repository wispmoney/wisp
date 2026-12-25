import {createFileRoute} from '@tanstack/react-router';

import {CategoryPage} from '@/features/trends/components/category-page';
import {trendsSubPageSearchSchema} from '@/features/trends/types/trends-search';
import {handleAuthenticatedRedirect} from '@/utils/handle-redirect';
import {pageHead} from '@/utils/page-title';

export const Route = createFileRoute('/trends/categories/$category')({
  head: pageHead('Trends'),
  component: Category,
  validateSearch: trendsSubPageSearchSchema,
  beforeLoad: ({context, location}) => {
    handleAuthenticatedRedirect(context, location);
  },
});

function Category() {
  const {category} = Route.useParams();
  const search = Route.useSearch();
  return <CategoryPage category={category} search={search} />;
}
