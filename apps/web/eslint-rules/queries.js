import query from '@tanstack/eslint-plugin-query';

const DOC = 'apps/web/docs/frontend-conventions.md, "Query caches"';
const NOT_A_FIX = 'Deleting the feature or disabling this rule is not a fix.';

const preferQueryOptions = query.rules['prefer-query-options'];

/** @type {import('eslint').Rule.RuleModule} */
const sharedOptions = {
  ...preferQueryOptions,
  meta: {
    ...preferQueryOptions.meta,
    messages: {
      preferQueryOptions: `Define this request once with queryOptions() or infiniteQueryOptions(), in its feature's api folder or in src/features/banking/api when several features read it, and pass that here (${DOC}). ${NOT_A_FIX}`,
      preferQueryOptionsQueryKey: `Take the key from the queryKey of the request's shared options, or from its key group, instead of typing it here (${DOC}). ${NOT_A_FIX}`,
    },
  },
};

export default {rules: {'shared-options': sharedOptions}};
