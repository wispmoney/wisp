export const PAGE_LOADED_AT = Date.now();

export const OFFLINE_LIMIT_MS = 24 * 60 * 60 * 1000;

export const loadedThisPage = (updatedAt: number) => updatedAt >= PAGE_LOADED_AT;

export const withinOfflineLimit = (updatedAt: number) => Date.now() - updatedAt < OFFLINE_LIMIT_MS;
