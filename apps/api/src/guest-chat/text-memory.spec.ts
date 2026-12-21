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
