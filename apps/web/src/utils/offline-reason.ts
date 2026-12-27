export const offlineReason = (action: 'save' | 'check' | 'undo' | 'add' | 'cancel' | 'send') =>
  `Offline\u00a0· Connect to ${action}`;
