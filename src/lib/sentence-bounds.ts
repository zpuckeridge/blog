const SENTENCE_END = /[.!?]/u;
const WHITESPACE = /\s/u;

// Marks that can cling to a sentence end: `"…."` `…)`. `…?`
const CLOSING_MARKS = new Set<string>([
  '"',
  "'",
  "“",
  "”",
  "‘",
  "’",
  ")",
  "]",
  "»",
  "›",
]);

const isSentenceEnd = (char: string | undefined): boolean =>
  char !== undefined && SENTENCE_END.test(char);

const isClosingMark = (char: string | undefined): boolean =>
  char !== undefined && CLOSING_MARKS.has(char);

const skipBackward = (
  prose: string,
  cursor: number,
  matches: (char: string | undefined) => boolean
): number => {
  let next = cursor;
  while (next > 0 && matches(prose[next - 1])) {
    next -= 1;
  }
  return next;
};

const includeFollowingMarks = (prose: string, end: number): number => {
  let next = end;
  while (isClosingMark(prose[next])) {
    next += 1;
  }
  return next;
};

/**
 * Bounds of the sentence a footnote cites.
 * A reference tucked against a closing quote (`"…."[1]`) must cover the
 * sentence. The quote is punctuation on that sentence, not a sentence of its own.
 */
export const sentenceBounds = (
  prose: string,
  referenceAt: number
): { end: number; start: number } => {
  const cursor = skipBackward(prose, referenceAt, (char) =>
    WHITESPACE.test(char ?? "")
  );

  let end = prose.length;
  let searchFrom = referenceAt;

  const beforeMarks = skipBackward(prose, cursor, isClosingMark);
  const beforeSentence = skipBackward(prose, beforeMarks, (char) =>
    WHITESPACE.test(char ?? "")
  );

  if (isSentenceEnd(prose[beforeSentence - 1])) {
    end = cursor;
    let after = referenceAt;
    while (after < prose.length && WHITESPACE.test(prose[after] ?? "")) {
      after += 1;
    }
    const withMarks = includeFollowingMarks(prose, after);
    if (withMarks > after) {
      end = withMarks;
    }
    searchFrom = beforeSentence - 1;
  } else {
    for (let index = referenceAt; index < prose.length; index += 1) {
      if (isSentenceEnd(prose[index])) {
        end = includeFollowingMarks(prose, index + 1);
        break;
      }
    }
  }

  let start = 0;
  for (let index = searchFrom - 1; index >= 0; index -= 1) {
    if (isSentenceEnd(prose[index])) {
      // `"…." Next` — the quote glued to the period belongs to the sentence that ended.
      start = includeFollowingMarks(prose, index + 1);
      break;
    }
  }
  while (WHITESPACE.test(prose[start] ?? "")) {
    start += 1;
  }

  return { end, start };
};
