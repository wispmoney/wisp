import {useMutation} from '@tanstack/react-query';

// apps/web/docs/frontend-conventions.md, "Query caches": a read that a write waits for runs as a mutation.
export function useAwaitedRead<Answer, Asked = void>(read: (asked: Asked) => Promise<Answer>) {
  const {mutateAsync} = useMutation({mutationFn: read});
  return mutateAsync;
}
