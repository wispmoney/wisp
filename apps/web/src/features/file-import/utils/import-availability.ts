// Nginx: answers with its own 502 page while the API restarts.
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
