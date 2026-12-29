export function withSearchParams(path: string, params: object) {
  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) searchParams.set(key, String(value));
  return `${path}?${searchParams.toString()}`;
}

export const LOGIN_PAGE = /^https?:\/\/[^/]+\/login(?:[?#]|$)/;
