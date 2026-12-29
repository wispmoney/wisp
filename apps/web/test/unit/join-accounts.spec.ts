import {QueryClient} from '@tanstack/react-query';
import {expect, test} from 'vitest';

import {JOIN_ACCOUNTS_KEY, forgetJoin} from '../../src/features/accounts/api/use-join-accounts';

test('an undone join is forgotten, and the other accounts joined in the same request are kept', async () => {
  const client = new QueryClient();
  const cache = client.getMutationCache();
  const [undone, kept] = ['a', 'b'].map((name) => ({
    importedAccountId: `imported-${name}`,
    syncedAccountId: `synced-${name}`,
  }));
  await cache
    .build(client, {mutationKey: JOIN_ACCOUNTS_KEY, mutationFn: () => Promise.resolve()})
    .execute({join: [undone, kept], keepApart: []});

  forgetJoin(client, undone.importedAccountId);

  expect(cache.getAll().map(({state}) => state.variables)).toEqual([{join: [kept], keepApart: []}]);
  client.clear();
});
