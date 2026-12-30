import { reviewMenu } from "../catalogue/menu-review";
import type { DishDraft } from "../catalogue/draft";
import { presentPublishedMenu } from "./publication.service";

const locale = (code: "hi" | "mr", name: string) => ({
  locale: code,
  revision: 1,
  draftRevision: 1,
  approved: true,
  names: [{ dishId: "bharta", name }],
});
const snapshot = {
  dishes: [
    { id: "bharta", name: "Baingan Bharta", pricePaise: 18000, profile: {} },
    { id: "dal", name: "Dal", pricePaise: 9000, profile: {} },
  ],
  media: [],
};

describe("published dish names", () => {
  it("gives every approved name, whichever language was opened", () => {
    const { dishes } = presentPublishedMenu(
      {
        version: 1,
        snapshot: {
          ...snapshot,
          locales: [locale("hi", "बैंगन भर्ता"), locale("mr", "वांग्याचं भरीत")],
        },
      },
      "hi",
    );
    expect(dishes[0]).toMatchObject({
      name: "बैंगन भर्ता",
      names: { en: "Baingan Bharta", hi: "बैंगन भर्ता", mr: "वांग्याचं भरीत" },
    });
    expect(dishes[1]).toMatchObject({ name: "Dal", names: { en: "Dal" } });
  });

  it("leaves a menu without translations as it was", () => {
    const { dishes } = presentPublishedMenu({
      version: 1,
      snapshot: { ...snapshot, locales: [] },
    });
    expect(dishes).toEqual(snapshot.dishes);
  });
});

describe("a complete ingredient list", () => {
  const review = (profile: DishDraft["profile"]) =>
    reviewMenu(
      [
        {
          id: "dal",
          name: "Dal",
          variants: [{ id: "one", name: "Regular", pricePaise: 9000 }],
          profile,
        } as DishDraft,
      ],
      1,
      true,
      false,
    );

  it("needs ingredients and a source before it can be published", () => {
    const recommendation = { ingredientsComplete: true };
    expect(review({ recommendation }).blockers.join(" ")).toMatch(
      /declaration source.*list the ingredients/s,
    );
    const ready = review({
      recommendation,
      ingredients: "lentils",
      source: "Head chef",
    });
    expect(ready.readyToPublish).toBe(true);
    expect(ready.preview[0].profile.recommendation).toMatchObject(
      recommendation,
    );
  });
});
