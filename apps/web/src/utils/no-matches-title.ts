export type Searched = {query?: string; what?: string; place?: string};

export function noMatchesTitle({query, what, place = ''}: Searched) {
  if (!query) return `No ${what} match these filters`;
  return what ? `No ${what} called "${query}"${place}` : `No matches for "${query}"${place}`;
}
