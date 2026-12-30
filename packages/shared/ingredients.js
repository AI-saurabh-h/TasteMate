const { ingredients } = require("./ingredients.json");

const languages = ["en", "hi", "mr", "hi-Latn", "mr-Latn"];

// Keep this in step with services/ai/ingredient_vocabulary.py. Both are tested
// against ingredient-cases.json.
function ingredientWords(text) {
  return (text ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\u093c/gu, "")
    .replace(/\u0901/gu, "\u0902")
    .split(/[^\p{L}\p{N}\p{M}]+/u)
    .filter(Boolean)
    .map((word) =>
      word.length > 3 ? word.replace(/(?<=o)es$|(?<!s)s$/u, "") : word,
    );
}

const ids = new Map();
let longest = 1;
for (const [id, entry] of Object.entries(ingredients)) {
  for (const language of languages) {
    for (const name of entry[language]) {
      const words = ingredientWords(name);
      longest = Math.max(longest, words.length);
      const phrase = words.join(" ");
      if (!ids.has(phrase)) ids.set(phrase, id);
    }
  }
}

function ingredientId(name) {
  return ids.get(ingredientWords(name).join(" "));
}

/** The longest names win, so "coconut milk" is coconut and not milk. */
function identifyIngredients(text) {
  const words = ingredientWords(text);
  const found = new Set();
  for (let at = 0; at < words.length;) {
    let width = Math.min(longest, words.length - at);
    while (width && !ids.has(words.slice(at, at + width).join(" "))) width--;
    if (width) found.add(ids.get(words.slice(at, at + width).join(" ")));
    at += width || 1;
  }
  return [...found];
}

/** The ingredients and every family they belong to. */
function withFamilies(found) {
  const all = new Set();
  const queue = [...found];
  while (queue.length) {
    const id = queue.pop();
    if (all.has(id) || !Object.hasOwn(ingredients, id)) continue;
    all.add(id);
    queue.push(...(ingredients[id].in ?? []));
  }
  return all;
}

exports.ingredientWords = ingredientWords;
exports.ingredientId = ingredientId;
exports.identifyIngredients = identifyIngredients;
exports.withFamilies = withFamilies;
exports.ingredientOptions = Object.entries(ingredients).map(([id, entry]) => ({
  id,
  name: entry.en[0],
}));
