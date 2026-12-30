import {useHeldFailure} from '@/hooks/use-held-failure';

import {TagLabel} from '../components/tag-label';
import {useGetTags} from './use-notes-and-tags';

export function useTagOptions() {
  const {tags, ...read} = useGetTags();
  const failure = useHeldFailure({...read, data: tags});
  return {
    tags,
    options: (tags ?? []).map(({id, name, color}) => ({
      value: id,
      label: name,
      drawn: <TagLabel tag={{name, color}} size='choice' />,
    })),
    answer: {
      pending: !tags,
      marked: false,
      loading: 'Loading your tags',
      failed: "Couldn't load your tags",
      failure,
    },
  };
}
