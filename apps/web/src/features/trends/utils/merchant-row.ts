export const merchantRow = (id: string) =>
  document.querySelector<HTMLElement>(
    `[data-opener-part='breakdown'] [data-report-opener='${CSS.escape(id)}']`,
  );
