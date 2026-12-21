// Fictional tasting notes and estimates. Never use for medical or allergy decisions.
// Per row: id, alias, time/rating, protein/carbs/fat, sour/bitter/salt/umami,
// richness/oil/moisture/crunch, occasion, potential allergens, pair, components,
// finish, selling point, possible adjustment, holding note.
const rows = `
paneer-tikka|grilled paneer|14 48 22 10 22 5 2 5 7 7 4 5 2|snack|milk|naan|paneer:tender,peppers:firm|smoke and lemony yogurt|The charred edges give the paneer a smoky bite.|less chilli in the marinade|The cubes firm up as they cool.
dhokla|dokla|5 44 6 29 4 5 1 4 3 3 2 7 1|light snack|mustard|samosa|cake:airy,mustard seeds:crunchy|gentle lemon tang|Steaming keeps the little squares light and springy.|tempering on the side|Keep covered to retain moisture.
samosa|aloo samosa|9 48 8 46 19 2 1 5 4 6 7 4 9|snack|wheat|chana-masala|pastry shell:crispy,potato and pea filling:soft|toasted cumin|The shell shatters before you reach the soft potato centre.|chutney separately|Best eaten straight away. Steam softens the shell in a closed box.
vada-pav|vada paav|7 47 9 48 14 3 1 6 5 6 7 5 7|snack|wheat|dhokla|potato fritter coating:crispy,bun:soft|lingering garlic and chilli|The spicy potato fritter gives a crunch inside a soft bun.|less garlic chutney|The bun absorbs steam, so eat it while hot.
pav-bhaji|pao bhaji|12 48 12 69 19 5 2 6 6 8 6 8 3|filling|milk and wheat|jalebi|mash:thick,buns:toasted|buttery tomato tang|Scoop the spiced mash up with the toasted buns.|less finishing butter|Pack the buns separately so they stay toasted.
idli|idly|5 45 6 35 1 3 1 3 2 1 1 7 1|light meal|unconfirmed|uttapam|surface:smooth,centre:porous|a gentle fermented tang|Three soft steamed cakes make a mild breakfast.|chutney separately|Keep covered as the cakes dry out when cool.
uttapam|uttappa|12 44 8 44 8 4 1 4 4 4 4 6 4|light meal|unconfirmed|idli|outer edge:crispy,centre:spongy|toasted onion|The rim crisps on the griddle while the centre stays fluffy.|skip the onion topping|The rim softens after stacking.
palak-paneer|spinach paneer|15 47 17 12 18 2 4 5 6 6 4 8 1|filling|milk|naan|spinach sauce:silky,paneer:soft|earthy spinach and garlic|The spinach is blended smooth around tender cubes of paneer.|less garlic|The gravy thickens as it cools.
shahi-paneer|royal paneer|16 46 16 18 27 3 1 4 5 9 5 7 1|filling|milk and cashews|naan|sauce:velvety,paneer:soft|cardamom and cashew|Cashews and cream give the gravy a mild, almost sweet finish.|less cream on top|The creamy sauce thickens on cooling.
paneer-butter-masala|butter paneer|15 49 18 17 26 5 2 5 7 9 6 8 1|filling|milk and cashews|naan|gravy:smooth,paneer:soft|butter and fenugreek|A little tomato tang balances the buttery sauce.|less finishing butter|The butter firms as the curry cools.
aloo-gobi|alu gobhi|13 43 6 30 10 2 2 5 4 4 5 4 3|main|unconfirmed|naan|potato:soft,cauliflower:tender|toasted cumin|Browning the cauliflower brings out a nutty flavour.|lighter oil|Browning softens in a covered container.
chana-masala|chhole|11 46 14 43 10 6 2 5 6 5 4 7 2|filling|unconfirmed|naan|chickpea skin:firm,centre:creamy|ginger and tomato|Whole chickpeas hold their bite in a tangy sauce.|less chilli|The sauce thickens as the chickpeas rest.
dal-makhani|black dal|10 49 13 32 18 3 2 5 8 9 5 8 1|filling|milk|naan|lentils:creamy,beans:tender|slow cooked buttery lentils|Slow cooking gives this dal its velvety body.|skip the cream garnish|It grows thicker as it rests.
rajma|kidney bean curry|11 44 14 41 8 4 1 5 6 5 3 8 1|filling|unconfirmed|naan|beans:soft,gravy:thick|roasted cumin|The beans are soft enough to mash into the gravy.|less chilli|The beans absorb sauce over time.
khichdi|khichri|13 45 11 51 7 1 1 3 3 3 2 8 1|light meal|milk|aloo-gobi|rice:soft,lentils:creamy|a gentle ghee aroma|Rice and mung dal cook together into a soft, comforting bowl.|skip the finishing ghee|Eat warm as the rice absorbs moisture.
naan|nan|7 45 7 43 6 2 1 4 3 4 3 4 2|bread|milk and wheat|dal-makhani|surface:toasted,centre:chewy|toasted wheat|The chewy middle is good for scooping up thick dal.|skip the butter brush|It gets firmer as it cools.
gulab-jamun|gulab jamoon|5 48 5 48 10 1 1 1 2 8 5 9 1|dessert|milk and wheat|samosa|outside:browned,centre:syrupy|rose water|Warm milk dumplings release rose syrup as you bite.|less syrup on the plate|The dumplings continue to soak up syrup.
jalebi|jilebi|8 46 3 51 9 3 1 1 1 6 6 5 8|dessert|milk and wheat|rice-kheer|outside:crispy,centre:juicy|saffron and a little tang|The crisp coils break open to release warm syrup.|extra syrup separately|Serve immediately as the syrup softens the crust.
rice-kheer|chawal ki kheer|4 45 5 29 6 1 1 1 2 7 2 8 2|dessert|milk and pistachios|jalebi|pudding:creamy,rice:soft|cardamom and milk|Chilled slow-cooked milk contrasts with little pieces of pistachio.|no garnish|Keep chilled until serving.
rasgulla|rasgola|4 44 6 38 3 2 1 1 1 4 1 10 1|dessert|milk|dhokla|curd balls:spongy,centre:juicy|a clean milky sweetness|These chilled curd balls spring back when you press them.|less syrup on the plate|Keep in syrup until serving so they stay juicy.
`
  .trim()
  .split("\n");
export function enrich(dish, index) {
  const [
    id,
    alias,
    values,
    occasion,
    risk,
    pair,
    parts,
    finish,
    special,
    adjustment,
    holding,
  ] = rows[index].split("|");
  if (id !== dish.id) throw new Error("Mismatched demo dish");
  const [
    minutes,
    ratingTenths,
    proteinGrams,
    carbGrams,
    fatGrams,
    sourness,
    bitterness,
    saltiness,
    umami,
    richness,
    oiliness,
    moisture,
    crunch,
  ] = values.split(" ").map(Number);
  const p = dish.profile,
    r = p.recommendation;
  const tags = [
    occasion,
    ...(occasion === "dessert" ? ["sweet"] : ["savoury"]),
    ...(minutes <= 8 ? ["quick"] : []),
    ...(ratingTenths >= 47 ? ["popular"] : []),
    ...(richness >= 7 ? ["rich"] : []),
    ...(oiliness <= 3 ? ["low oil"] : []),
    ...(proteinGrams >= 14 ? ["protein"] : []),
    ...(p.heat <= 3 ? ["mild"] : []),
    ...(p.heat >= 6 ? ["spicy"] : []),
    ...(occasion === "light meal" || occasion === "light snack"
      ? ["light"]
      : []),
    ...(p.ingredients.includes("paneer") ? ["paneer"] : []),
    ...(["khichdi", "rajma", "dal-makhani", "rice-kheer"].includes(id)
      ? ["comfort"]
      : []),
  ];
  Object.assign(p, {
    occasion,
    sourness,
    bitterness,
    saltiness,
    umami,
    calories: 4 * (proteinGrams + carbGrams) + 9 * fatGrams,
    servingSize: "1",
    servingUnit: "regular portion (demo estimate)",
    allergens:
      "Demo only · " +
      (risk === "unconfirmed" ? "allergens unconfirmed" : "possible " + risk) +
      ". Ask staff about ingredients and cross-contact.",
  });
  r.aliases.push(alias);
  r.pairingDishIds = [pair];
  r.textures = [
    ...r.textures.filter((t) => !t.component),
    ...parts.split(",").map((pair) => {
      const [component, texture] = pair.split(":");
      return { component, texture };
    }),
  ];
  r.demo = {
    minutes,
    ratingTenths,
    proteinGrams,
    carbGrams,
    fatGrams,
    richness,
    oiliness,
    moisture,
    crunch,
    imageIndex: index + 1,
    finish,
    special,
    adjustment,
    holding,
    tags: [...new Set(tags)],
    dietary:
      (risk.includes("milk")
        ? "Milk ingredients listed. "
        : "Vegan status unconfirmed. ") +
      "Jain suitability and substitutions require kitchen confirmation.",
  };
  return dish;
}
