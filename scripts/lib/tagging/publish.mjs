// Which AI tags to show, from stored votes. Pure; the caller reads votes and writes quote_tags.

/**
 * @param {Map<string, Set<number>> } votesByConfig  config name -> tag ids it proposed for one quote
 * @param {Set<string>} judgedBy  configs that returned a valid result for this quote
 * @param {{ configs: string[], minVotes: number, minVotesForTag?: (tagId: number) => number }} rule
 *   minVotesForTag overrides minVotes per tag (e.g. by the tag's dimension)
 * @returns {Array<{ tagId: number, votes: number }>} tags to publish (empty unless every
 *   rule config judged the quote, so a missing run never lowers the bar)
 */
export function publishedTagsForQuote(votesByConfig, judgedBy, rule) {
  if (!rule.configs.every((c) => judgedBy.has(c))) return [];
  const counts = new Map();
  for (const config of rule.configs) {
    for (const tagId of votesByConfig.get(config) ?? []) {
      counts.set(tagId, (counts.get(tagId) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .filter(([tagId, votes]) => votes >= (rule.minVotesForTag?.(tagId) ?? rule.minVotes))
    .map(([tagId, votes]) => ({ tagId, votes }))
    .sort((a, b) => a.tagId - b.tagId);
}
