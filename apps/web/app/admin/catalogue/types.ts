import type { components } from "../../../../../packages/contracts/generated/api";

export type OutletDraft = components["schemas"]["OutletDraftResponse"];
export type DraftUpdate = components["schemas"]["UpdateOutletDraft"];
export type Draft = DraftUpdate["draft"];
export type Dish = Draft["dishes"][number];
export type SavedDraft = components["schemas"]["SavedDraftResponse"];
export type MenuReview = components["schemas"]["MenuReview"];
