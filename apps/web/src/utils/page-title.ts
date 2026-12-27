export const APP_TITLE = 'Wisp';

const titleOf = (title: string) => ({meta: [{title}]});

export const appHead = () => titleOf(APP_TITLE);

export const pageHead = (page: string) => () => titleOf(`${page} · ${APP_TITLE}`);
