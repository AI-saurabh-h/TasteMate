import { saveDraft } from "../catalogue/actions";
import { catalogueRequest } from "../catalogue/request";
import { saveDetails } from "./actions";

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("../catalogue/actions", () => ({ saveDraft: jest.fn() }));
jest.mock("../catalogue/request", () => ({ catalogueRequest: jest.fn() }));

const saved = jest.mocked(saveDraft);

async function save(
  fields: Record<string, string>,
  profile: Record<string, unknown> = {},
) {
  jest.mocked(catalogueRequest).mockResolvedValue(
    Response.json({
      masterRevision: 1,
      outletRevision: 2,
      draft: { dishes: [{ id: "kheer", name: "Kheer", profile }] },
    }),
  );
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  const message = await saveDetails("kheer", 2, "", form);
  return {
    message,
    facts: saved.mock.calls.at(-1)?.[0].draft.dishes[0].profile?.recommendation,
  };
}

describe("saving dish ingredients", () => {
  beforeEach(() => {
    saved.mockReset();
    saved.mockResolvedValue({ revision: 3, message: "" } as never);
  });

  it("stores the matches the manager approved", async () => {
    const { message, facts } = await save({
      ingredients: "milk, house blend, rice",
      "ingredient:milk": "milk",
      "ingredient:house blend": "",
      "ingredient:removed": "onion",
      ingredientsComplete: "on",
    });
    expect(message).toBe("Dish details saved.");
    expect(facts).toEqual({
      ingredientLinks: [{ listed: "milk", ingredientId: "milk" }],
      ingredientsComplete: true,
    });
  });

  it("asks for a new confirmation when the ingredients change", async () => {
    const { message, facts } = await save(
      { ingredients: "milk, rice, cashews", ingredientsComplete: "on" },
      {
        ingredients: "milk, rice",
        recommendation: { ingredientsComplete: true },
      },
    );
    expect(message).toContain("confirm the full list again");
    expect(facts).toBeUndefined();
  });

  it("does not confirm an empty list", async () => {
    const { message } = await save({ ingredientsComplete: "on" });
    expect(message).toContain("List the ingredients");
    expect(saved).not.toHaveBeenCalled();
  });
});
