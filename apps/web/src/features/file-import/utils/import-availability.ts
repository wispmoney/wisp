/** A proxy in front of the API answers with a page instead (a 502 while the API restarts), which says nothing about the route. */
export function isApiServerError(status: number, body: unknown): boolean {
  return (
    status >= 500 &&
    typeof body === 'object' &&
    body !== null &&
    'statusCode' in body &&
    body.statusCode === status &&
    'message' in body &&
    typeof body.message === 'string'
  );
}
