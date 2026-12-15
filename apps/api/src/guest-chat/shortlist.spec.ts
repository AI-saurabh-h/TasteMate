import type { PublishedMenu } from "../publication/publication.dto";
import { prepareMenu } from "../recommendations/ranking";
import {
  guestQuote,
  saveSelections,
  waiterQuote,
  type ShortlistState,
} from "./shortlist";

function published(
  version: number,
  pricePaise: number,
  sideAvailable = true,
): PublishedMenu {
  return {
    version,
    media: [],
    dishes: [
      {
        id: "rice",
        name: "Rice",
        pricePaise,
        profile: {
          recommendation: {
            includedSides: ["Chutney"],
            pairingDishIds: ["dal"],
          },
          paidExtras: [{ id: "raita", name: "Extra raita", pricePaise: 2_000 }],
        },
      },
      { id: "dal", name: "Dal", pricePaise: 8_000, profile: {} },
    ],
    availability: {
      version,
      dishes: [
        { dishId: "rice", status: "available" },
        { dishId: "dal", status: sideAvailable ? "available" : "sold_out" },
      ],
    },
  };
}

const session: ShortlistState = {
  revision: 0,
  items: [],
  expiresAt: "2030-01-01T00:00:00.000Z",
  locale: "en",
  kitchenConfirmation: false,
  canShareKitchenConfirmation: true,
  feedback: true,
};

describe("Current shortlist quote", () => {
  it("only suggests available approved pairings and separates included sides from paid extras", () => {
    const menu = prepareMenu(published(1, 12_550));
    const items = saveSelections(menu, session.items, [
      {
        dishId: "rice",
        quantity: 2,
        extras: [{ extraId: "raita", quantity: 1 }],
      },
    ]);
    expect(guestQuote(menu, { ...session, items })).toMatchObject({
      subtotalPaise: 27_100,
      items: [
        {
          includedSides: ["Chutney"],
          extras: [{ name: "Extra raita", subtotalPaise: 2_000 }],
        },
      ],
      pairingDishIds: ["dal"],
      kitchenConfirmation: false,
    });
    expect(
      guestQuote(prepareMenu(published(1, 12_550, false)), {
        ...session,
        items,
      }).pairingDishIds,
    ).toEqual([]);
  });

  it("updates prices and excludes unavailable dishes when opening the waiter view", () => {
    const items = saveSelections(
      prepareMenu(published(1, 12_550)),
      [],
      [
        { dishId: "rice", quantity: 2, extras: [] },
        { dishId: "dal", quantity: 1, extras: [] },
      ],
    );
    const quote = waiterQuote(
      prepareMenu(published(2, 13_000, false)),
      { ...session, items, kitchenConfirmation: true },
      "mr",
    );
    expect(quote).toMatchObject({
      locale: "mr",
      subtotalPaise: 26_000,
      kitchenConfirmation: true,
      items: [
        { dishId: "rice", priceChanged: true, unitPricePaise: 13_000 },
        { dishId: "dal", available: false, unitPricePaise: null },
      ],
    });
    expect(quote).not.toHaveProperty("feedback");
    expect(quote).not.toHaveProperty("canShareKitchenConfirmation");
  });

  it("rejects unavailable and mismatched extras and permits removing a stale choice", () => {
    const menu = prepareMenu(published(1, 12_550, false));
    expect(() =>
      saveSelections(
        menu,
        [],
        [
          {
            dishId: "rice",
            quantity: 1,
            extras: [{ extraId: "wrong-extra", quantity: 1 }],
          },
        ],
      ),
    ).toThrow();
    expect(() =>
      saveSelections(menu, [], [{ dishId: "dal", quantity: 1, extras: [] }]),
    ).toThrow();
    const items = saveSelections(
      prepareMenu(published(1, 12_550)),
      [],
      [{ dishId: "dal", quantity: 2, extras: [] }],
    );
    expect(saveSelections(menu, items, [])).toEqual([]);
    expect(() =>
      saveSelections(menu, items, [{ dishId: "dal", quantity: 3, extras: [] }]),
    ).toThrow();
  });
});
