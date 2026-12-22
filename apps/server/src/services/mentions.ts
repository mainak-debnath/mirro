/**
 * Finds who a comment mentions. People are written as `@Display Name`; the longest
 * matching name wins so "@Ann Lee" is not mistaken for "@Ann". A name only counts
 * when it ends at a word boundary, so "@Anna" does not mention "Ann".
 */
export function findMentions<T extends { userId: string; displayName: string }>(
  body: string,
  candidates: readonly T[],
): T[] {
  const lower = body.toLowerCase();
  const byLength = [...candidates].sort((a, b) => b.displayName.length - a.displayName.length);
  const found = new Map<string, T>();

  for (let at = lower.indexOf('@'); at !== -1; at = lower.indexOf('@', at + 1)) {
    const rest = lower.slice(at + 1);
    const match = byLength.find((c) => {
      const name = c.displayName.toLowerCase();
      return rest.startsWith(name) && !/[\p{L}\p{N}_]/u.test(rest.charAt(name.length));
    });
    if (match) found.set(match.userId, match);
  }
  return [...found.values()];
}
