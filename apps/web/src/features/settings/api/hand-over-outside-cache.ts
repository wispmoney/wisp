// apps/web/docs/frontend-conventions.md, "Settings": the secret lives only in the form's state.
export function handOverOutsideCache<Request, Response>(
  request: (dto: Request) => Promise<Response>,
  handOver: (response: Response) => void,
) {
  return async (dto: Request): Promise<void> => {
    handOver(await request(dto));
  };
}
