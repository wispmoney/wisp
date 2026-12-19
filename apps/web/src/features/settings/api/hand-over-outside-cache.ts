// apps/web/docs/settings-screens.md, "Secrets shown once": the secret lives only in the form's state.
export function handOverOutsideCache<Request, Response>(
  request: (dto: Request) => Promise<Response>,
  handOver: (response: Response) => void,
) {
  return async (dto: Request): Promise<void> => {
    handOver(await request(dto));
  };
}
