export function ingredientWords(text?: string): string[];
export function ingredientId(name: string): string | undefined;
export function identifyIngredients(text?: string): string[];
export function withFamilies(ids: Iterable<string>): Set<string>;
export const ingredientOptions: { id: string; name: string }[];
