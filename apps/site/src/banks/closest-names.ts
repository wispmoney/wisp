export type Candidate = {shown: string; forms: readonly string[]};

const ONE_MISTAKE_FROM = 4;
const TWO_MISTAKES_FROM = 8;

const mostMistakes = (length: number) => {
  if (length >= TWO_MISTAKES_FROM) return 2;
  return length >= ONE_MISTAKE_FROM ? 1 : 0;
};

function mistakesBetween(left: string, right: string, most: number): number {
  if (Math.abs(left.length - right.length) > most) return most + 1;
  let before: number[] = [];
  let above = Array.from({length: right.length + 1}, (_, index) => index);
  for (let row = 1; row <= left.length; row++) {
    const current = new Array<number>(right.length + 1).fill(most + 1);
    current[0] = row;
    let least = row;
    const last = Math.min(right.length, row + most);
    for (let column = Math.max(1, row - most); column <= last; column++) {
      const isSame = left[row - 1] === right[column - 1];
      let fewest = Math.min(
        above[column]! + 1,
        current[column - 1]! + 1,
        above[column - 1]! + Number(!isSame),
      );
      const isSwap = left[row - 1] === right[column - 2] && left[row - 2] === right[column - 1];
      if (row > 1 && column > 1 && isSwap) fewest = Math.min(fewest, before[column - 2]! + 1);
      current[column] = fewest;
      least = Math.min(least, fewest);
    }
    if (least > most) return most + 1;
    [before, above] = [above, current];
  }
  return above[right.length]!;
}

export const joined = (text: string) => text.replaceAll(' ', '');

export function closest(
  asked: readonly string[],
  candidates: readonly Candidate[],
  count: number,
): string[] {
  const wanted = [...new Set(asked.map(joined))];
  let least = Infinity;
  let names = new Set<string>();
  for (const {shown, forms} of candidates)
    for (const name of forms)
      for (const word of wanted) {
        const most = Math.min(mostMistakes(word.length), least);
        const mistakes = mistakesBetween(word, name, most);
        if (mistakes > most) continue;
        if (mistakes < least) names = new Set();
        least = mistakes;
        names.add(shown);
      }
  return [...names].slice(0, count);
}
