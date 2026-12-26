import {useHeldFailure} from '@/hooks/use-held-failure';

import {TagMark} from '../components/tag-mark';
import {useGetTags} from './use-notes-and-tags';

export function useTagOptions() {
  const {tags, ...read} = useGetTags();
  const failure = useHeldFailure({...read, data: tags});
  return {
    tags,
    options: (tags ?? []).map(({id, name, color}) => ({
      value: id,
      label: name,
      mark: <TagMark color={color} />,
    })),
    answer: {
      pending: !tags,
      loading: 'Loading your tags',
      failed: "Couldn't load your tags",
      failure,
    },
  };
}
