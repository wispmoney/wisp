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
  | 'leave'
  | 'create'
  | 'delete'
  | 'reconnect';

export const offlineReason = (action: OfflineAction) => `Offline\u00a0· Connect to ${action}`;
