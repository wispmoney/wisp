export type FirstHome = {accountId: string; imported?: {words: string; rows: number; at: number}};

let kept: FirstHome | null = null;

export const keepFirstHome = (next: FirstHome) => {
  kept = next;
};
export const forgetFirstHome = () => {
  kept = null;
};
export const firstHomeOf = (accountId: string | undefined) =>
  kept !== null && kept.accountId === accountId ? kept : null;
