import type { PublishedMenu } from "../publication/publication.dto";
import type { CheckRequest, RecommendationIntent } from "./recommendation.dto";
import { prepareMenu, rankCandidates, recheckSelection } from "./ranking";

const published: PublishedMenu = {
  version: 3,
  media: [],
  availability: {
    version: 3,
    dishes: [
      { dishId: "paneer", status: "available" },
      { dishId: "chicken", status: "available" },
      { dishId: "dal", status: "available" },
    ],
  },
  dishes: [
    {
      id: "paneer",
      name: "Paneer",
      pricePaise: 12_550,
      profile: {
        menuMark: "veg",
        heat: 3,
        gravy: "Thick",
        recommendation: {
          serves: 1,
          textures: [{ component: "Paneer", texture: "soft" }],
        },
      },
    },
    {
      id: "chicken",
      name: "Chicken",
      pricePaise: 15_000,
      profile: { menuMark: "non-veg", recommendation: { serves: 1 } },
    },
    {
      id: "dal",
      name: "Dal",
      pricePaise: 10_000,
      profile: { menuMark: "veg", heat: "na", gravy: "Thick", texture: "soft" },
    },
  ],
};

const intent: RecommendationIntent = {
  staffHandoff: false,
  groups: [{ id: "table", size: 2 }],
  budgetPaise: 30_000,
  requireFullPortions: true,
  diet: "veg",
};

const selection = [{ dishId: "paneer", groupId: "table", quantity: 2 }];

function submission(request: Partial<CheckRequest> = {}): CheckRequest {
  const { menuVersion, availabilityRevision } = prepareMenu(published);
  return {
    qrCode: "exampleMenuQr123",
    turnId: "76d383ff-9ee4-4fee-9569-c64b0405dc05",
    intent,
    selection,
    menuVersion,
    availabilityRevision,
    ...request,
  };
}

describe("Published recommendation policy", () => {
  it("requires verified crisp texture and ignores component-only or conditional descriptions", () => {
    const fixtures: PublishedMenu = {
      ...published,
      dishes: published.dishes.map((dish) => ({
        ...dish,
        profile: {
          texture:
            dish.id === "paneer"
              ? "Soft paneer with crisp capsicum"
              : dish.id === "chicken"
                ? "Crisp crepe with soft filling"
                : "Crispy only when reheated",
          recommendation:
            dish.id === "paneer"
              ? { textures: [{ component: "capsicum", texture: "crispy" }] }
              : undefined,
        },
      })),
    };
    const crisp: RecommendationIntent = {
      staffHandoff: false,
      groups: [{ id: "table", size: 1 }],
      facts: [{ field: "texture", value: "crispy", mode: "required" }],
    };
    const menu = prepareMenu(fixtures);
    expect(
      rankCandidates(menu, crisp).groups[0].dishes.map(({ id }) => id),
    ).toEqual(["chicken"]);
    expect(
      recheckSelection(
        menu,
        submission({
          intent: crisp,
          availabilityRevision: menu.availabilityRevision,
          selection: [{ dishId: "chicken", groupId: null, quantity: 1 }],
        }),
      ),
    ).toMatchObject({ status: "verified", subtotalPaise: 15_000 });
    expect(
      recheckSelection(
        menu,
        submission({
          intent: crisp,
          availabilityRevision: menu.availabilityRevision,
          selection: [{ dishId: "paneer", groupId: null, quantity: 1 }],
        }),
      ).status,
    ).toBe("ineligible");
  });

  it("ranks the published light-meal label ahead of calorie data and keeps the basis on recheck", () => {
    const fixtures: PublishedMenu = {
      ...published,
      dishes: published.dishes.map((dish) => ({
        ...dish,
        profile: {
          ...dish.profile,
          calories: dish.id === "paneer" ? 350 : 220,
          servingSize: "150",
          servingUnit: "g",
          occasion:
            dish.id === "paneer" ? "Breakfast or a light meal" : "Dinner",
          recommendation: undefined,
        },
      })),
    };
    const menu = prepareMenu(fixtures);
    const light = { ...intent, requireFullPortions: false, preferLight: true };
    expect(
      rankCandidates(menu, light).groups[0].dishes.map(({ id }) => id),
    ).toEqual(["paneer", "dal"]);
    expect(recheckSelection(menu, submission({ intent: light }))).toMatchObject(
      {
        status: "verified",
        lines: [{ dishId: "paneer", lightPreferenceBasis: "light_meal" }],
      },
    );
  });

  it("returns the covered vegetarian quantity and exact paise subtotal", () => {
    const menu = prepareMenu(published);
    expect(rankCandidates(menu, intent).groups[0].dishes).toMatchObject([
      {
        id: "paneer",
        suggestedQuantity: 2,
        suggestedSubtotalPaise: 25_100,
        coversGroup: true,
      },
    ]);
    expect(recheckSelection(menu, submission())).toMatchObject({
      status: "verified",
      subtotalPaise: 25_100,
      coversParty: true,
    });
    expect(
      recheckSelection(
        menu,
        submission({ intent: { ...intent, budgetPaise: 25_099 } }),
      ),
    ).toMatchObject({
      status: "over_budget",
      subtotalPaise: null,
      lines: [],
    });
  });

  it("enforces the exact component, gravy, and known taste", () => {
    const strict: RecommendationIntent = {
      ...intent,
      requireFullPortions: false,
      facts: [
        { field: "gravy", value: "thick", mode: "required" },
        {
          field: "texture",
          value: "soft",
          component: "paneer",
          mode: "required",
        },
      ],
      tastes: [{ field: "heat", min: 1, max: 3, mode: "required" }],
    };
    expect(
      rankCandidates(prepareMenu(published), strict).groups[0].dishes.map(
        ({ id }) => id,
      ),
    ).toEqual(["paneer"]);
  });

  it("checks mixed groups independently and disallows incompatible shared dishes", () => {
    const mixed: RecommendationIntent = {
      ...intent,
      diet: undefined,
      groups: [
        { id: "veg", size: 1, diet: "veg" },
        { id: "meat", size: 1, diet: "non-veg" },
      ],
    };
    const menu = prepareMenu(published);
    const groups = rankCandidates(menu, mixed).groups;
    expect(groups.map(({ dishes }) => dishes.map(({ id }) => id))).toEqual([
      ["paneer"],
      ["chicken"],
      [],
    ]);
    expect(
      recheckSelection(
        menu,
        submission({
          intent: mixed,
          selection: [{ dishId: "chicken", groupId: null, quantity: 2 }],
        }),
      ),
    ).toMatchObject({ status: "ineligible", lines: [] });
  });

  it("rejects stale availability and publication after candidate selection", () => {
    const changed: PublishedMenu = {
      ...published,
      availability: {
        version: 3,
        dishes: [{ dishId: "paneer", status: "sold_out" }],
      },
    };
    expect(recheckSelection(prepareMenu(changed), submission())).toMatchObject({
      status: "availability_changed",
      lines: [],
    });
    expect(
      recheckSelection(
        prepareMenu({
          ...changed,
          version: 4,
          availability: { version: 4, dishes: [] },
        }),
        submission(),
      ),
    ).toMatchObject({ status: "menu_changed", lines: [] });
  });

  it("routes an explicit food safety request to staff without candidates", () => {
    expect(
      rankCandidates(prepareMenu(published), { ...intent, staffHandoff: true }),
    ).toMatchObject({
      status: "staff_handoff",
      groups: [],
    });
  });
});

it("excludes declined dishes from ranking and live checks", () => {
  const menu = prepareMenu(published);
  const more = { ...intent, excludeDishIds: ["paneer"] };
  expect(rankCandidates(menu, more).groups[0].dishes).toEqual([]);
  expect(recheckSelection(menu, submission({ intent: more })).status).toBe(
    "ineligible",
  );
});

it("prioritizes a quick meal over plain bread and excludes missing tags", () => {
  const snapshot = structuredClone(published);
  snapshot.dishes[0].name = "Plain bread";
  snapshot.dishes[1].name = "Rice bowl";
  for (const [index, dish] of snapshot.dishes.entries()) {
    dish.profile.menuMark = "veg";
    dish.profile.recommendation = {
      serves: 1,
      demo: {
        minutes: index + 4,
        ratingTenths: 45,
        richness: 4,
        oiliness: 4,
        moisture: 5,
        crunch: 3,
        imageIndex: index + 1,
        proteinGrams: 9,
        carbGrams: 15,
        fatGrams: 7,
        finish: "tang",
        special: "warm",
        adjustment: "less salt",
        dietary: "unverified",
        holding: "eat warm",
        tags:
          index === 0 ? ["quick", "bread"] : index === 1 ? ["quick"] : ["rich"],
      },
    };
  }
  const ranked = rankCandidates(prepareMenu(snapshot), {
    ...intent,
    facts: [{ field: "preference", mode: "required", value: "quick" }],
  });
  expect(ranked.groups[0].dishes.map((dish) => dish.id)).toEqual([
    "chicken",
    "paneer",
  ]);
});
