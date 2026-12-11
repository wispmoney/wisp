import {AccessTokenSettings} from './access-token-settings';
import {McpConnectionSettings} from './mcp-connection-settings';

export function IntegrationsSettings() {
  return (
    <>
      <AccessTokenSettings />
      <McpConnectionSettings />
    </>
  );
}
