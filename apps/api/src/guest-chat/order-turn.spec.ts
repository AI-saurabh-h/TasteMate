import { orderTurn } from "./order-turn";
import type { ShortlistState } from "./shortlist";
import type { TurnMemory } from "./text-reply";
import type { PublishedMenu } from "../publication/publication.dto";

jest.mock("../feature-flags", () => ({ isFeatureEnabled: () => true }));

const menu: PublishedMenu = {
  version: 1,
  media: [],
  dishes: [
    {
      id: "rice",
      name: "Rice",
      pricePaise: 9000,
      profile: { recommendation: { pairingDishIds: ["dal"] } },
    },
    { id: "dal", name: "Dal", pricePaise: 11000, profile: {} },
    { id: "samosa", name: "Samosa", pricePaise: 8000, profile: {} },
  ],
  availability: {
    version: 1,
    dishes: [
      { dishId: "rice", status: "available" },
      { dishId: "dal", status: "available" },
      { dishId: "samosa", status: "sold_out" },
    ],
  },
};
function guest(initial: TurnMemory = {}) {
  let memory = initial;
  const state: ShortlistState = {
    revision: 0,
    items: [],
    expiresAt: "2030-01-01T00:00:00Z",
    locale: "en",
    kitchenConfirmation: false,
    canShareKitchenConfirmation: false,
    feedback: null,
  };
  return async (text: string) => {
    const answer = await orderTurn(
      text,
      "en",
      menu,
      memory,
      async () => state,
      async (_, items) => {
        state.items = items;
        state.revision++;
        return "ok";
      },
    );
    if (answer) memory = answer.memory;
    return answer?.reply.reply;
  };
}

test("guest changes quantity, removes one portion and confirms with staff", async () => {
  const ask = guest({ budgetPaise: 20000 });
  expect(await ask("add two rice")).not.toContain("Dal");
  expect(await ask("Actually, make it three")).toContain("3 servings of Rice");
  expect(await ask("remove one rice")).toContain("2 servings of Rice");
  expect(await ask("confirm my order")).toContain(
    "Show your list to the waiter",
  );
});
test("unavailable dish stays off the shortlist", async () => {
  const ask = guest();
  expect(await ask("add Samosa")).toContain("unavailable");
  expect(await ask("show my order")).toContain("empty");
});
test("guest accepts the one suggested pairing", async () => {
  const ask = guest({ lastShownDishIds: ["rice", "dal"] });
  expect(await ask("add the first one")).toContain("Would you like Dal");
  expect(await ask("yes")).toContain("one serving of Dal");
  expect(await ask("show my order")).toContain(
    "one serving of Rice, one serving of Dal",
  );
  await ask("remove Dal");
  expect(await ask("add rice")).not.toContain("Would you like");
});
