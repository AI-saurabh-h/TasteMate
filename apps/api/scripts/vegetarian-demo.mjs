import { enrich } from "./demo-profiles.mjs";
// Synthetic portions, flavour scores, preparations and prices for a fresh local outlet.
import process from "node:process";
import console from "node:console";
const rows = `
Paneer Tikka|Paneer_tikka|220|6 cubes|golden cubes with charred edges|firm outside and soft inside|paneer, yogurt, peppers, chilli|smoky and tangy|grilled|2|6
Dhokla|Dhokla|95|4 squares|pale yellow squares with mustard seeds|airy and springy|rice, chickpeas, mustard, lemon|lightly sour|steamed|4|2
Samosa|samosa-recipe-punjabi-samosa|80|2 pieces|golden triangles|a crisp, flaky shell with a soft potato and pea filling|wheat, potato, peas, cumin|earthy and savoury|deep fried|1|4
Vada Pav|Vada_pav|65|1 bun|golden fritter in a split bun|a crunchy coating on the potato fritter inside a soft bun|wheat bun, potato, gram flour, garlic, chilli|garlicky and fiery|fried and assembled|2|8
Pav Bhaji|Pav_bhaji|160|250 g mash and 2 buns|orange red mash beside toasted buns|thick and buttery|potato, tomato, peas, butter, wheat buns|tangy and buttery|griddle mashed|3|7
Idli|idli-recipe-how-to-make-soft-idlis|90|3 cakes|white round domes|soft and porous|rice, black gram, salt|mildly tangy|steamed|1|1
Uttapam|uttapam-recipe|125|1 large pancake|white pancake dotted with red and green|spongy with crisp edges|rice, black gram, tomato, onion, chilli|tangy and onion rich|griddle cooked|2|4
Palak Paneer|Palak_paneer|250|250 g bowl|ivory cubes in deep green sauce|silky spinach with tender cubes|spinach, paneer, garlic, cumin|earthy and garlicky|simmered|2|4
Shahi Paneer|Shahi_paneer|285|250 g bowl|pale orange sauce with cream swirls|velvety with soft cubes|paneer, tomato, cream, cashews, cardamom|rich and nutty|simmered|5|2
Paneer Butter Masala|paneer-butter-masala|270|250 g bowl|bright orange gravy with ivory cubes|smooth with soft paneer|paneer, butter, tomato, cashews, fenugreek|buttery and tangy|simmered|4|4
Aloo Gobi|Aloo_gobi|180|220 g plate|turmeric yellow florets and potato chunks|tender with browned edges|potato, cauliflower, turmeric, cumin|warm and earthy|pan roasted|2|4
Chana Masala|Chana_masala|190|250 g bowl|brown chickpeas in red sauce|firm chickpeas with creamy centres|chickpeas, tomato, onion, ginger, chilli|tangy and bold|simmered|2|7
Dal Makhani|Dal_makhani|225|250 ml bowl|dark brown lentils streaked with cream|thick and creamy|black gram, kidney beans, butter, cream, tomato|buttery and earthy|slow cooked|3|3
Rajma|Rajma|185|250 ml bowl|red beans in rust coloured gravy|soft beans in thick gravy|kidney beans, tomato, cumin, onion|earthy and tangy|slow cooked|2|4
Khichdi|moong-dal-khichdi-recipe|155|300 g bowl|yellow rice with visible lentils|soft and spoonable|rice, mung dal, ghee, cumin|mild and nutty|pressure cooked|1|2
Naan|naan-recipe-without-yeast|55|1 flatbread|cream oval with toasted brown spots|chewy with puffy edges|wheat, yogurt, baking powder, butter|buttery and lightly tangy|skillet baked|2|1
Gulab Jamun|gulab-jamun-recipe-with-khoya|110|2 pieces|dark brown balls in amber syrup|soft and syrup soaked|milk solids, wheat flour, sugar, rose water|floral and milky|fried and soaked|10|1
Jalebi|jalebi-recipe|90|3 spirals|glossy orange coils|crisp with a juicy centre|wheat flour, sugar, saffron, yogurt|syrupy with a slight tang|fried and soaked|10|1
Rice Kheer|rice-kheer-recipe-chawal-ki-kheer|120|150 ml bowl|ivory pudding with green pistachios|creamy with soft rice grains|rice, milk, sugar, pistachios, cardamom|milky and fragrant|slow simmered|7|1
Rasgulla|rasgulla-recipe|105|2 pieces|white balls in clear syrup|spongy and juicy|milk curds, sugar, lemon juice|clean and milky|boiled in syrup|9|1
`
  .trim()
  .split("\n");
const categories = ["Snacks", "Mains", "Desserts"].map((name) => ({
  name,
  id: name.toLowerCase(),
}));
const texturesByDish = {
  "paneer-tikka": ["firm", "soft"],
  dhokla: ["airy", "springy"],
  samosa: ["crispy", "flaky"],
  "vada-pav": ["crispy"],
  "pav-bhaji": ["buttery"],
  idli: ["soft", "airy"],
  uttapam: ["spongy", "crispy"],
  "palak-paneer": ["silky", "soft"],
  "shahi-paneer": ["soft", "smooth"],
  "paneer-butter-masala": ["smooth", "soft"],
  "aloo-gobi": ["tender"],
  "chana-masala": ["firm"],
  "dal-makhani": ["creamy"],
  rajma: ["soft"],
  khichdi: ["soft"],
  naan: ["chewy"],
  "gulab-jamun": ["soft", "juicy"],
  jalebi: ["crispy", "juicy"],
  "rice-kheer": ["creamy", "soft"],
  rasgulla: ["spongy", "juicy"],
};
const dishes = rows
  .map((row, i) => {
    const [
      name,
      slug,
      price,
      portion,
      colour,
      texture,
      ingredients,
      aroma,
      prepStyle,
      sweetness,
      heat,
    ] = row.split("|");
    const id = name.toLowerCase().replaceAll(" ", "-");
    const aliases =
      {
        "chana-masala": ["chole"],
        "rice-kheer": ["kheer"],
        "vada-pav": ["wada pav", "vada pao"],
        "dal-makhani": ["daal makhani", "dal makhni"],
        rasgulla: ["rosogolla"],
        uttapam: ["uthappam"],
        "shahi-paneer": ["shahi panir"],
      }[id] ?? [];
    return {
      id,
      name,
      categoryId: categories[i < 7 ? 0 : i < 16 ? 1 : 2].id,
      variants: [
        {
          id: id + "-regular",
          name: "Regular",
          pricePaise: Number(price) * 100,
        },
      ],
      addOns: [],
      profile: {
        diet: "veg",
        portion,
        colour,
        texture,
        ingredients,
        aroma,
        prepStyle,
        sweetness: Number(sweetness),
        heat: Number(heat),
        temperature:
          i >= 18 ? "chilled" : i === 1 ? "room temperature" : "warm",
        gravy: [7, 8, 9, 11, 12, 13].includes(i) ? "thick" : "no gravy",
        recommendation: {
          serves: 1,
          aliases,
          pairingDishIds: i >= 7 && i <= 13 ? ["naan"] : [],
          textures: texturesByDish[id].map((texture) => ({ texture })),
        },
        source:
          slug.includes("_") || slug === "Rajma" || slug === "Dhokla"
            ? "https://en.wikipedia.org/wiki/" + slug
            : "https://www.vegrecipesofindia.com/" + slug + "/",
      },
    };
  })
  .map(enrich);
let token;
async function call(path, body, method = "POST") {
  const response = await globalThis.fetch("http://127.0.0.1:3001/v1/" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token && { Authorization: "Bearer " + token }),
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw Error(await response.text());
  return response.json();
}
process.stdin.setEncoding("utf8");
let password = "";
for await (const chunk of process.stdin) password += chunk;
token = (
  await call("identity/login", { username: "demo", password: password.trim() })
).token;
await call(
  "catalogue/outlet-draft",
  {
    outletRevision: 0,
    masterRevision: 0,
    draft: { categories, dishes, priceOverrides: {} },
  },
  "PUT",
);
await call("catalogue/outlet-draft/review", { outletRevision: 1 });
await call("menu-publication", {
  currentVersion: 0,
  draftRevision: 1,
  approvedLocales: [],
});
const { code } = await call("menu-qr", { currentCode: null });
console.log("/menu/" + code + "/chat?locale=en");
