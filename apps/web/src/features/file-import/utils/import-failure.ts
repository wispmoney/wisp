import {HttpError, NetworkError} from '@/utils/request-errors';

import {LostImportError} from '../api/use-import-files';
import {type ImportFailure, describeRefusal, toBankImportError} from './refusal-copy';

export function toFailure(
  error: unknown,
  options: {mapper: boolean; file?: number},
): ImportFailure {
  if (error instanceof LostImportError)
    return {
      kind: 'failed',
      error: error.reason,
      toasted: false,
      mayHaveArrived: true,
    };
  if (error instanceof HttpError && !(error instanceof NetworkError)) {
    const refusal = toBankImportError(error.status, error.body);
    if (refusal)
      return describeRefusal(
        options.file === undefined ? refusal : {...refusal, file: options.file},
        options,
      );
  }
  return {
    kind: 'failed',
    error,
    toasted: error instanceof HttpError && error.toasted,
  };
}
