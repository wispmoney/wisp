import {useRef, useState} from 'react';

import {AccessTokenSettings} from './access-token-settings';
import {CreateTokenDialog} from './create-token-dialog';
import {McpConnectionSettings} from './mcp-connection-settings';

/** Access tokens and the steps to connect an AI tool, which share one Create token dialog. */
export function IntegrationsSettings() {
  // The dialog lives outside both sections, so the one-time reveal survives the list refresh.
  const [creating, setCreating] = useState(false);
  // Each opening mounts a fresh dialog, so it starts clean.
  const [creation, setCreation] = useState(0);
  // Focus returns to whichever Create token button opened it, or to the listed tokens' one once the first token
  // replaced the empty state that held the opener.
  const opener = useRef<HTMLElement | null>(null);
  const listedCreate = useRef<HTMLButtonElement>(null);
  const startCreating = (event: React.MouseEvent<HTMLElement>) => {
    opener.current = event.currentTarget;
    setCreation((count) => count + 1);
    setCreating(true);
  };

  return (
    <div className='space-y-10'>
      <AccessTokenSettings onCreate={startCreating} listedCreateRef={listedCreate} />
      <McpConnectionSettings onCreate={startCreating} />
      <CreateTokenDialog
        key={creation}
        open={creating}
        onOpenChange={setCreating}
        onClosed={() =>
          (opener.current?.isConnected ? opener.current : listedCreate.current)?.focus()
        }
      />
    </div>
  );
}
