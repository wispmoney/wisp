export type BankSearch = {query: string; inCountry: boolean};

export const NO_SEARCH: BankSearch = {query: '', inCountry: false};

export const searchesEverywhere = ({query, inCountry}: BankSearch) =>
  query.trim() !== '' && !inCountry;
