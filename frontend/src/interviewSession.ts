export type InterviewMode = "sequence" | "random";

export interface InterviewItem {
  id: number;
  difficulty: string;
}

export interface InterviewOptions {
  mode: InterviewMode;
  difficulty: string;
  random?: () => number;
}

export function createInterviewItems<T extends InterviewItem>(items: T[], options: InterviewOptions): T[] {
  const filteredItems = options.difficulty
    ? items.filter((item) => item.difficulty === options.difficulty)
    : [...items];

  if (options.mode === "sequence") {
    return filteredItems;
  }

  return shuffleItems(filteredItems, options.random ?? Math.random);
}

function shuffleItems<T>(items: T[], random: () => number) {
  const shuffledItems = [...items];
  for (let index = shuffledItems.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [shuffledItems[index], shuffledItems[swapIndex]] = [shuffledItems[swapIndex], shuffledItems[index]];
  }
  return shuffledItems;
}
