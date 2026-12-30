import { boundedMemory } from "./text-reply";

it("keeps only bounded structured guest preferences", () => {
  const ids = Array.from({ length: 25 }, (_, i) => String(i));
  const input = {
    shownDishIds: [...ids, "raw text"],
    rejectedDishIds: ids,
    lastShownDishIds: ids,
    question: "raw text",
    replyStyle: "hi-Latn" as const,
  };
  expect(boundedMemory(input)).toEqual({
    shownDishIds: ids.slice(-20),
    rejectedDishIds: ids.slice(-20),
    lastShownDishIds: ids.slice(-3),
    replyStyle: "hi-Latn",
  });
});

it("keeps approved texture preferences only", () => {
  expect(boundedMemory({ texture: "crispy" })).toEqual({ texture: "crispy" });
  expect(boundedMemory(JSON.parse('{"texture":"guest input"}'))).toEqual({});
});

it("retains validated flavor and course refinements across turns", () => {
  expect(
    boundedMemory({ heat: "spicy", course: "main", texture: "crispy" }),
  ).toEqual({
    heat: "spicy",
    course: "main",
    texture: "crispy",
  });
  expect(
    boundedMemory(JSON.parse('{"heat":"guest input","course":"guest input"}')),
  ).toEqual({});
});

it("retains only bounded menu vocabulary keys", () => {
  const menuFocus = ["a".repeat(32)];
  expect(boundedMemory({ menuFocus })).toEqual({ menuFocus });
  expect(boundedMemory({ menuFocus: ["guest input"] })).toEqual({});
  expect(boundedMemory({ menuFocus: Array(9).fill(menuFocus[0]) })).toEqual({});
});

it("retains exclusions only as bounded menu vocabulary keys", () => {
  const excludedKeys = Array.from({ length: 12 }, () => "b".repeat(32));
  expect(boundedMemory({ excludedKeys })).toEqual({ excludedKeys });
  expect(boundedMemory({ excludedKeys: ["paneer"] })).toEqual({});
});

it("retains a price floor and the dishes offered beyond a limit", () => {
  const memory = { minPricePaise: 20000, relaxedDishIds: ["a", "b"] };
  expect(boundedMemory(memory)).toEqual(memory);
  expect(
    boundedMemory({ minPricePaise: -1, relaxedDishIds: ["a", "b", "c"] }),
  ).toEqual({ relaxedDishIds: ["b", "c"] });
});

it("retains the offered pair and the last verified question topic", () => {
  expect(
    boundedMemory({
      lastDetail: "course",
      lastOfferIds: ["old", "a", "invalid id", "b"],
    }),
  ).toEqual({ lastDetail: "course", lastOfferIds: ["a", "b"] });
  expect(boundedMemory(JSON.parse('{"lastDetail":"raw input"}'))).toEqual({});
});
