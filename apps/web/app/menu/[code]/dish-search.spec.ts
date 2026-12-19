import { filterMenuDishes, matchDishNames } from "./dish-search";

const dishes = [
  { name: "Masala Dosa" },
  { name: "Paneer Tikka" },
  { name: "मसाला डोसा" },
  { name: "आम की लस्सी" },
];

it("looks up partial dish names with mixed case, whitespace and reordered words", () => {
  expect(matchDishNames(dishes, "  DoS    mas  ")).toEqual([dishes[0]]);
});

it("keeps Marathi and Hindi text searchable", () => {
  expect(matchDishNames(dishes, "डोसा")).toEqual([dishes[2]]);
  expect(matchDishNames(dishes, "आम लस्सी")).toEqual([dishes[3]]);
});

it("shows the whole menu for an empty query and no results for an unknown name", () => {
  expect(matchDishNames(dishes, "  ")).toEqual(dishes);
  expect(matchDishNames(dishes, "biryani")).toEqual([]);
});

it("combines name, vegetarian and live availability filters", () => {
  const menu = [
    { id: "paneer", name: "Paneer Tikka", vegetarian: true },
    { id: "chicken", name: "Chicken Tikka", vegetarian: false },
    { id: "mushroom", name: "Mushroom Tikka", vegetarian: true },
    { id: "dosa", name: "Masala Dosa", vegetarian: true },
  ];
  const availableIds = new Set(["paneer", "chicken", "dosa"]);

  expect(filterMenuDishes(menu, "tikka", true, availableIds)).toEqual([
    menu[0],
  ]);
  expect(filterMenuDishes(menu, "tikka", false, availableIds)).toEqual([
    menu[0],
    menu[1],
  ]);
  expect(filterMenuDishes(menu, "tikka", true)).toEqual([menu[0], menu[2]]);
  expect(filterMenuDishes(menu, "", false, new Set())).toEqual([]);
});
