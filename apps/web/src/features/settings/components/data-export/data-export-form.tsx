import {useStartDataExport} from '../../api/use-data-export';
import {ReauthForm} from '../reauth-form';
import {useSettingsForm} from '../use-settings-form';

export function DataExportForm() {
  const {close} = useSettingsForm();
  const {startExport, isPending} = useStartDataExport();
  return (
    <ReauthForm
      line="You get a zip with your transactions as a CSV you can import again, and everything else in your account as JSON. We email you when it's ready."
      failure="Couldn't start the export. Try again."
      submit='Export'
      busyLabel='Starting export…'
      action='export'
      isPending={isPending}
      onSubmit={async (body) => {
        await startExport(body);
        close();
      }}
    />
  );
}
