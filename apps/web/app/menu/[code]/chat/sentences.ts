// Split only on a sentence boundary followed by whitespace, preserving decimals.
export function sentences(reply: string) {
  return reply
    .trim()
    .split(/(?<=[।!?.])\s+/u)
    .filter(Boolean);
}
