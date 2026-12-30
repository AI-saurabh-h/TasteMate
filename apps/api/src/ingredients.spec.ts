import {
  identifyIngredients,
  ingredientId,
  withFamilies,
} from "@tastemate/shared/ingredients";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const shared = join(__dirname, "../../../packages/shared");
const read = (name: string) =>
  JSON.parse(readFileSync(join(shared, name), "utf8"));
const { identify } = read("ingredient-cases.json") as {
  identify: [string, string[], string[]][];
};
const { ingredients } = read("ingredients.json") as {
  ingredients: Record<string, Record<string, string[]>>;
};

describe("shared ingredient vocabulary", () => {
  it.each(identify)("reads %s", (text, direct, families) => {
    expect(identifyIngredients(text)).toEqual(direct);
    expect([...withFamilies(direct)].sort()).toEqual(
      [...direct, ...families].sort(),
    );
  });

  it("links only to known families and gives each name one meaning", () => {
    for (const [id, entry] of Object.entries(ingredients)) {
      for (const parent of entry.in ?? [])
        expect(ingredients).toHaveProperty([parent]);
      for (const language of ["en", "hi", "mr", "hi-Latn", "mr-Latn"])
        for (const name of entry[language])
          expect([name, ingredientId(name)]).toEqual([name, id]);
    }
  });
});
