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

it("persists only known sensory preferences and prompts", () => {
  const memory = {
    texture: "crisp",
    taste: "mild",
    followUp: "texture",
  } as const;
  expect(boundedMemory(memory)).toEqual(memory);
  expect(
    boundedMemory(
      JSON.parse(
        '{"texture":"guest text","taste":"raw","followUp":"prompt"}',
      ) as typeof memory,
    ),
  ).toEqual({});
});
