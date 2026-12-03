// Beside the config, wherever Playwright is started from; apps/web/.gitignore keeps them out of Git.
const AUTH_DIR = `${import.meta.dirname}/../../playwright/.auth`;

export const VERIFIED_USER_AUTH_FILE = `${AUTH_DIR}/verified-user.json`;
export const UNVERIFIED_USER_AUTH_FILE = `${AUTH_DIR}/unverified-user.json`;
export const PW_RESET_USER_AUTH_FILE = `${AUTH_DIR}/pw-reset-user.json`;
export const EMAIL_CHANGE_USER_AUTH_FILE = `${AUTH_DIR}/email-change-user.json`;
export const OWN_TRANSFER_USER_AUTH_FILE = `${AUTH_DIR}/own-transfer-user.json`;
export const BULK_CATEGORY_USER_AUTH_FILE = `${AUTH_DIR}/bulk-category-user.json`;
export const LEFT_OUT_USER_AUTH_FILE = `${AUTH_DIR}/left-out-user.json`;
export const RECURRING_USER_AUTH_FILE = `${AUTH_DIR}/recurring-user.json`;
export const HOME_USER_AUTH_FILE = `${AUTH_DIR}/home-user.json`;
