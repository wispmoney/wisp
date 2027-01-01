import type {ExampleAnswers} from '@wisp/contracts';

const whateverTheDay = (read: string) => read.replace(/\d{4}-\d{2}-\d{2}/g, 'day');

export const kindsOfRead = ({reads}: ExampleAnswers) => [
  ...new Set(Object.keys(reads).map(whateverTheDay)),
];

export function answersEvery(kinds: readonly string[], answers: ExampleAnswers) {
  const answered = new Set(kindsOfRead(answers));
  return kinds.every((kind) => answered.has(kind));
}
