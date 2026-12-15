import { ConflictException } from "@nestjs/common";
import { prepareMenu } from "../recommendations/ranking";
import type { Locale } from "../publication/publication.dto";
import type {
  GuestShortlist,
  ShortlistExtraInput,
  ShortlistItemInput,
  WaiterShortlist,
} from "./shortlist.dto";

interface SavedExtra extends ShortlistExtraInput {
  savedPricePaise: number;
}

interface SavedDish extends ShortlistItemInput {
  savedPricePaise: number;
  extras: SavedExtra[];
}

export interface ShortlistState {
  revision: number;
  items: SavedDish[];
  expiresAt: string;
  locale: Locale;
  canShareKitchenConfirmation: boolean;
  kitchenConfirmation: boolean;
  feedback: boolean | null;
}

type Menu = ReturnType<typeof prepareMenu>;

function validPrice(paise: number) {
  return Number.isSafeInteger(paise) && paise >= 0;
}

function quote(
  entry: { quantity: number; savedPricePaise: number },
  option: { name: string; pricePaise: number } | undefined,
  available: boolean,
) {
  const price =
    available && option && validPrice(option.pricePaise)
      ? option.pricePaise
      : null;
  return {
    name: option?.name ?? null,
    quantity: entry.quantity,
    unitPricePaise: price,
    subtotalPaise:
      price === null ? null : safePaise(BigInt(price) * BigInt(entry.quantity)),
    available: price !== null,
    priceChanged: price !== null && price !== entry.savedPricePaise,
  };
}

function safePaise(value: bigint): number | null {
  return value > BigInt(Number.MAX_SAFE_INTEGER) ? null : Number(value);
}

export function saveSelections(
  menu: Menu,
  previous: ShortlistState["items"],
  selection: ShortlistItemInput[],
): ShortlistState["items"] {
  const saved = new Map(previous.map((item) => [item.dishId, item]));
  return selection.map((item) => {
    const prior = saved.get(item.dishId);
    const available = menu.available.get(item.dishId);
    const savedPricePaise = prior?.savedPricePaise ?? available?.pricePaise;
    if (
      savedPricePaise === undefined ||
      (!available && prior && item.quantity > prior.quantity)
    )
      throw new ConflictException("This dish is no longer available.");
    const options = new Map(
      available?.profile.paidExtras?.map((extra) => [extra.id, extra]),
    );
    const priorExtras = new Map(
      prior?.extras.map((extra) => [extra.extraId, extra]),
    );
    return {
      dishId: item.dishId,
      quantity: item.quantity,
      savedPricePaise,
      extras: item.extras.map((extra) => {
        const old = priorExtras.get(extra.extraId);
        const option = options.get(extra.extraId);
        const availablePrice =
          option && validPrice(option.pricePaise)
            ? option.pricePaise
            : undefined;
        const savedPricePaise = old?.savedPricePaise ?? availablePrice;
        if (
          savedPricePaise === undefined ||
          (availablePrice === undefined && old && extra.quantity > old.quantity)
        )
          throw new ConflictException(
            "This extra is no longer available for the selected dish.",
          );
        return { ...extra, savedPricePaise };
      }),
    };
  });
}

export function waiterQuote(
  menu: Menu,
  state: ShortlistState,
  locale: Locale,
): WaiterShortlist {
  const items = state.items.map((item) => {
    const dish = menu.dishes.get(item.dishId);
    const available = menu.available.has(item.dishId);
    const extras = new Map(
      dish?.profile.paidExtras?.map((extra) => [extra.id, extra]),
    );
    return {
      ...quote(item, dish, available),
      dishId: item.dishId,
      includedSides: available
        ? (dish?.profile.recommendation?.includedSides ?? [])
        : [],
      extras: item.extras.map((extra) => ({
        ...quote(extra, extras.get(extra.extraId), available),
        extraId: extra.extraId,
      })),
    };
  });
  let total = 0n;
  let quotable = true;
  for (const line of items.flatMap((dish) => [dish, ...dish.extras])) {
    if (!line.available) continue;
    if (line.subtotalPaise === null) {
      quotable = false;
      break;
    }
    total += BigInt(line.subtotalPaise);
  }
  return {
    locale,
    expiresAt: state.expiresAt,
    menuVersion: menu.menuVersion,
    items,
    subtotalPaise: quotable ? safePaise(total) : null,
    kitchenConfirmation:
      state.canShareKitchenConfirmation && state.kitchenConfirmation,
  };
}

export function guestQuote(menu: Menu, state: ShortlistState): GuestShortlist {
  const chosen = new Set(state.items.map(({ dishId }) => dishId));
  const pairings = new Set(
    [...chosen].flatMap(
      (id) =>
        menu.available.get(id)?.profile.recommendation?.pairingDishIds ?? [],
    ),
  );
  return {
    ...waiterQuote(menu, state, state.locale),
    revision: state.revision,
    feedback: state.feedback,
    canShareKitchenConfirmation: state.canShareKitchenConfirmation,
    choices: [...menu.available.values()].map((dish) => ({
      dishId: dish.id,
      name: dish.name,
      pricePaise: dish.pricePaise,
      paidExtras:
        dish.profile.paidExtras?.filter((extra) =>
          validPrice(extra.pricePaise),
        ) ?? [],
    })),
    pairingDishIds: [...pairings].filter(
      (id) => menu.available.has(id) && !chosen.has(id),
    ),
  };
}
