type OfflineAction =
  | 'save'
  | 'check'
  | 'undo'
  | 'add'
  | 'cancel'
  | 'send'
  | 'export'
  | 'download'
  | 'log out'
  | 'create'
  | 'revoke'
  | 'delete'
  | 'reconnect';

export const offlineReason = (action: OfflineAction) => `Offline\u00a0· Connect to ${action}`;
