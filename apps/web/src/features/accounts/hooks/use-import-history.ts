import {useBankImports} from '@/features/file-import/api/use-bank-imports';
import {useKnownSize} from '@/hooks/use-known-size';

export function useImportHistory() {
  const {data: imports, state, isFetching} = useBankImports();
  const count = useKnownSize('imports', imports?.length);
  const isShown = state !== 'off' && !!count;
  return {
    isShown,
    mayAppear: !isShown && (state === 'unknown' || isFetching),
    toReview: (imports ?? []).reduce((sum, {rowsDoubtful}) => sum + rowsDoubtful, 0),
  };
}
