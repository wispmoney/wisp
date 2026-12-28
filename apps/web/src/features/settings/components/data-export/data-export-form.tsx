import {unlessHidden} from '@/utils/hidden-amounts';

import {START_EXPORT_KEY, useStartDataExport} from '../../api/use-data-export';
import {ReauthForm} from '../reauth-form';
import {useClosesOnceDone} from '../use-settings-form';

const LINE =
  "You get a zip with your transactions as a CSV you can import again, and everything else in your account as JSON. We email you when it's ready.";

export function DataExportForm() {
  useClosesOnceDone(START_EXPORT_KEY);
  const {startExport, isPending} = useStartDataExport();
  return (
    <ReauthForm
      line={LINE + unlessHidden('', ' The file contains your real amounts.')}
      failure="Couldn't start the export. Try again."
      submit='Export'
      busyLabel='Starting export…'
      action='export'
      isPending={isPending}
      onSubmit={startExport}
    />
  );
}
