export const EMAIL_PATTERN = /\b[\w.+-]+@[\w.-]+\.[A-Z]{2,}\b/gi;
export const URL_PATTERN = /\b(?:https?|ftp):\/\/[^\s]+|\bwww\.[^\s]+/gi;

export const holdsAddress = (text: string) => [EMAIL_PATTERN, URL_PATTERN].some((pattern) => text.search(pattern) >= 0);
