import {createFileRoute} from '@tanstack/react-router';

export const Route = createFileRoute('/settings/integrations/')({
  staticData: {isUnderList: true},
});
