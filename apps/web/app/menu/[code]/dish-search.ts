function normalize(value: string) {
  return value.normalize("NFKC").toLowerCase().trim();
}

export function matchDishNames<T extends { name: string }>(
  dishes: T[],
  query: string,
) {
  const normalized = normalize(query);
  if (!normalized) return dishes;
  const terms = normalized.split(/\s+/u);
  return dishes.filter(({ name }) => {
    const dish = normalize(name);
    return terms.every((term) => dish.includes(term));
  });
}

export function filterMenuDishes<
  T extends { id: string; name: string; vegetarian: boolean },
>(
  dishes: T[],
  query: string,
  vegetarian: boolean,
  availableIds?: ReadonlySet<string>,
) {
  return matchDishNames(dishes, query).filter(
    (dish) =>
      (!vegetarian || dish.vegetarian) &&
      (!availableIds || availableIds.has(dish.id)),
  );
}
