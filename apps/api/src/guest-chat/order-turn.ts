import type { GuestDish } from "../catalogue/catalogue.dto";
import type { Locale, PublishedMenu } from "../publication/publication.dto";
import { prepareMenu } from "../recommendations/ranking";
import { guestQuote, saveSelections, type ShortlistState } from "./shortlist";
import type { TurnMemory } from "./text-reply";
import { isFeatureEnabled } from "../feature-flags";
import type { GuestSessionStore } from "./session.store";
import { maxPartySize } from "../recommendations/recommendation.dto";

function parse(question: string, pending?: string) {
  // Safety questions always go through the handoff gate, even during edits.
  if (
    /allerg|intoleran|gluten|safe|without|अॅलर्ज|ॲलर्ज|अलर्ज|एलर्ज|ऍलर्ज|शिवाय|बिना/i.test(
      question,
    )
  )
    return;
  const text = question
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966))
    .replace(/^(?:please |actually[, ]+|कृपया )|(?: please|[?.!।])+$/g, "")
    .trim();
  if (pending && /^(yes(?: please)?|sure|हो|चालेल|हाँ|हां|ठीक है)$/.test(text))
    return { op: "accept", target: pending };
  if (pending && /^(no|no thanks|नको|नाही|नहीं)$/.test(text))
    return { op: "review", target: "" };
  if (
    /^(?:(?:show|read|confirm|check)(?: me)? (?:my|our|the) (?:order|list|shortlist)|what(?:'s| is) (?:in|on) (?:my|our) (?:order|list|shortlist)|माझी यादी दाखवा|ऑर्डर (?:दिखाओ|दाखवा|कन्फर्म करा|कन्फर्म करो))$/.test(
      text,
    )
  )
    return { op: "review", target: "" };
  // "I'll have something that doesn't contain paneer" is a question, not an edit.
  if (
    /\b(?:something|anything|whatever|similar|cheaper)\b|कुछ|काहीतरी|काही|\b(?:kuch|kahi)\b/u.test(
      text,
    )
  )
    return;
  if (
    /\b(?:not|no|except|avoid|free)\b|n[’']t\b|\b(?:doesnt|dont|isnt|cant)\b|\b(?:react|reaction|hives|rash|sick)\b|नको|नहीं|नसलेल|त्रास|दिक्कत/u.test(
      text,
    )
  )
    return;
  const en =
    /^(add|remove|take off|make it|change to|i(?:’|')ll have|i'll take) (.+?)(?: (?:to|from) (?:my|the) (?:list|order|shortlist))?$/.exec(
      text,
    );
  if (en)
    return {
      op: /remove|take off/.test(en[1])
        ? "remove"
        : /make|change/.test(en[1])
          ? "set"
          : "add",
      target: en[2],
    };
  const indic =
    /^(.+?) (?:लिस्ट में |यादीत |ऑर्डरमध्ये )?(जोड़ दो|जोड़ो|ऐड करो|ऐड करा|जोडा|घ्या|हटा दो|काढा|करा|कर दो)$/.exec(
      text,
    );
  if (indic)
    return {
      op: /काढा|हटा/.test(indic[2])
        ? "remove"
        : /^(करा|कर दो)$/.test(indic[2])
          ? "set"
          : "add",
      target: indic[1],
    };
}

const amounts: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  एक: 1,
  दोन: 2,
  दो: 2,
  तीन: 3,
  चार: 4,
  पाच: 5,
  पाँच: 5,
};
// For menus published without approved translations, such as the demo menu.
const names: Record<string, [string, string]> = {
  "Paneer Tikka": ["पनीर टिक्का", "पनीर टिक्का"],
  Dhokla: ["ढोकला", "ढोकळा"],
  Samosa: ["समोसा", "समोसा"],
  "Vada Pav": ["वड़ा पाव", "वडापाव"],
  "Pav Bhaji": ["पाव भाजी", "पावभाजी"],
  Idli: ["इडली", "इडली"],
  Uttapam: ["उत्तपम", "उत्तप्पा"],
  "Palak Paneer": ["पालक पनीर", "पालक पनीर"],
  "Shahi Paneer": ["शाही पनीर", "शाही पनीर"],
  "Paneer Butter Masala": ["पनीर बटर मसाला", "पनीर बटर मसाला"],
  "Aloo Gobi": ["आलू गोभी", "आलू गोबी"],
  "Chana Masala": ["चना मसाला", "चना मसाला"],
  "Dal Makhani": ["दाल मखनी", "डाळ मखनी"],
  Rajma: ["राजमा", "राजमा"],
  Khichdi: ["खिचड़ी", "खिचडी"],
  Naan: ["नान", "नान"],
  "Gulab Jamun": ["गुलाब जामुन", "गुलाबजाम"],
  Jalebi: ["जलेबी", "जिलेबी"],
  "Rice Kheer": ["चावल की खीर", "तांदळाची खीर"],
  Rasgulla: ["रसगुल्ला", "रसगुल्ला"],
};
const clean = (s: string) =>
  s.toLowerCase().normalize("NFKC").replace(/[\s-]/g, "");
export async function orderTurn(
  question: string,
  locale: Locale,
  menu: PublishedMenu,
  memory: TurnMemory,
  read: () => Promise<ShortlistState | null>,
  save: (
    state: ShortlistState,
    items: ShortlistState["items"],
  ) => ReturnType<GuestSessionStore["saveShortlist"]>,
) {
  const command = parse(question, memory.pendingSide);
  if (!command || !isFeatureEnabled("text_chat_enabled")) return null;
  memory = { ...memory, pendingSide: undefined };
  if (/जोडा|काढा|करा|घ्या|माझी|दाखवा/.test(question)) locale = "mr";
  else if (/जोड़|हटा|करो|दिखाओ/.test(question)) locale = "hi";
  const tr = (en: string, hi: string, mr: string) =>
    locale === "mr" ? mr : locale === "hi" ? hi : en;
  const result = (reply: string) => ({
    reply: { reply },
    memory,
    outcome: "clarification" as const,
  });
  const state = await read();
  if (!state)
    return result(
      tr(
        "Your session has ended.",
        "आपका सेशन खत्म हो गया है।",
        "तुमचं सत्र संपलं आहे.",
      ),
    );
  const current = prepareMenu(menu);
  const label = (dish: Pick<GuestDish, "name" | "names">) => {
    const base = dish.names?.en ?? dish.name;
    return (
      dish.names?.[locale] ??
      (locale !== "en" && Object.hasOwn(names, base)
        ? names[base][locale === "mr" ? 1 : 0]
        : dish.name)
    );
  };
  const portions = (name: string, quantity: number) =>
    tr(
      quantity === 1
        ? "one serving of " + name
        : quantity + " servings of " + name,
      name + " की " + quantity + " प्लेट",
      quantity + " प्लेट " + name,
    );
  if (command.op === "review") {
    const quote = guestQuote(current, state);
    if (!quote.items.length)
      return result(
        tr(
          "Your list is empty. What would you like to add?",
          "आपकी लिस्ट खाली है। क्या जोड़ें?",
          "तुमची यादी रिकामी आहे. काय घेणार?",
        ),
      );
    const items = quote.items
      .map(
        (d) =>
          portions(
            d.name
              ? label(current.dishes.get(d.dishId) ?? { name: d.name })
              : tr("unlisted dish", "पुराना व्यंजन", "पूर्वीचा पदार्थ"),
            d.quantity,
          ) +
          (d.available
            ? ""
            : tr(" (unavailable)", " (उपलब्ध नहीं)", " (उपलब्ध नाही)")),
      )
      .join(", ");
    return result(
      tr(
        "You’ve saved " +
          items +
          ". Show your list to the waiter to place the order.",
        "आपकी लिस्ट में " + items + " है। ऑर्डर देने के लिए वेटर को दिखाएँ।",
        "तुमच्या यादीत " + items + " आहे. ऑर्डर देण्यासाठी वेटरला यादी दाखवा.",
      ),
    );
  }
  const accepted = command.op === "accept";
  if (accepted) {
    const quote = guestQuote(current, state);
    if (!quote.pairingDishIds.includes(command.target))
      return result(
        tr(
          "Your list has changed. What would you like to add?",
          "आपकी लिस्ट बदल गई है। क्या जोड़ें?",
          "यादी बदलली आहे. काय जोडूया?",
        ),
      );
    command.op = "add";
  }
  const tokens = command.target
    .replace(/^(?:the )?(first|second) one$/, "$1")
    .replace(/^(?:a |an |मला |मुझे )/, "")
    .replace(/(?: plates? of | servings? of )/, " ")
    .split(/\s+/);
  const countWord = accepted
    ? undefined
    : tokens.find((w) => Object.hasOwn(amounts, w) || /^\d+$/.test(w));
  if (countWord) tokens.splice(tokens.indexOf(countWord), 1);
  const count = countWord ? (amounts[countWord] ?? Number(countWord)) : 1;
  const target = clean(tokens.join(" "));
  const clarify = () =>
    result(
      tr(
        "Which dish on the menu should I change?",
        "मेन्यू में से कौन सी डिश बदलूँ?",
        "मेनूमधला कोणता पदार्थ बदलूया?",
      ),
    );
  if (count < 1 || count > maxPartySize || (command.op === "set" && !countWord))
    return clarify();
  const matches = accepted
    ? menu.dishes.filter((d) => d.id === command.target)
    : menu.dishes.filter((d) =>
        [
          d.name,
          d.id,
          ...Object.values(d.names ?? {}),
          ...(d.profile.recommendation?.aliases ?? []),
          ...(Object.hasOwn(names, d.name) ? names[d.name] : []),
        ].some(
          (alias) => clean(alias) === target || clean(alias) + "s" === target,
        ),
      );
  if (matches.length > 1) return clarify();
  let dish = matches.at(0);
  if (!dish) {
    const previous = memory.lastShownDishIds ?? [];
    let id: string | undefined;
    if (["first", "thefirstone", "पहिला", "पहला"].includes(target))
      id = previous[0];
    else if (["second", "thesecondone", "दुसरा", "दूसरा"].includes(target))
      id = previous[1];
    else if (["it", "that", "thatone", "हे", "वो", ""].includes(target))
      id =
        command.op !== "add" && state.items.length === 1
          ? state.items[0].dishId
          : previous.length === 1
            ? previous[0]
            : undefined;
    dish = id ? current.dishes.get(id) : undefined;
  }
  if (!dish) return clarify();
  const { id: dishId, profile } = dish;
  const name = label(dish);
  const existing = state.items.find((i) => i.dishId === dishId);
  if (command.op !== "remove" && !current.available.has(dish.id))
    return result(
      tr(
        name + " is unavailable right now. Shall we pick something else?",
        name + " अभी उपलब्ध नहीं है। कुछ और देखें?",
        name + " सध्या उपलब्ध नाही. दुसरं काही पाहूया?",
      ),
    );
  if (memory.kitchenCheck && command.op !== "remove")
    return result(
      tr(
        "Let’s check with the kitchen before adding that.",
        "इसे जोड़ने से पहले किचन से पक्का कर लें।",
        "हे घेण्याआधी किचनकडून खात्री करून घेऊया.",
      ),
    );
  if (command.op !== "add" && !existing) return clarify();
  const quantity =
    command.op === "remove"
      ? countWord
        ? Math.max(0, (existing?.quantity ?? 0) - count)
        : 0
      : command.op === "set"
        ? count
        : (existing?.quantity ?? 0) + count;
  if (
    quantity > maxPartySize ||
    (!existing && state.items.length >= maxPartySize)
  )
    return clarify();
  const selection = state.items.filter((i) => i.dishId !== dishId);
  const items = saveSelections(current, state.items, [
    ...selection,
    ...(quantity
      ? [{ dishId: dish.id, quantity, extras: existing?.extras ?? [] }]
      : []),
  ]);
  if ((await save(state, items)) !== "ok")
    return result(
      tr(
        "Your list changed while we were talking. Could you check it and try again?",
        "अभी आपकी लिस्ट बदली है। एक बार देखकर फिर बताइए।",
        "आत्ताच यादी बदलली आहे. एकदा पाहून पुन्हा सांगा.",
      ),
    );
  if (!quantity)
    return result(
      tr(
        "I’ve taken " + name + " off your list.",
        name + " आपकी लिस्ट से हटा दिया।",
        name + " तुमच्या यादीतून काढलं.",
      ),
    );
  memory = { ...memory, lastShownDishIds: [dish.id] };
  const quote = guestQuote(current, { ...state, items });
  const pair = quote.pairingDishIds
    .filter((id) => profile.recommendation?.pairingDishIds?.includes(id))
    .map((id) => current.available.get(id))
    .find(
      (d) =>
        d &&
        (memory.budgetPaise == null ||
          (quote.subtotalPaise !== null &&
            quote.subtotalPaise + d.pricePaise <= memory.budgetPaise)),
    );
  const serving = portions(name, quantity);
  let reply = existing
    ? tr(
        "I’ve updated that to " + serving + ".",
        "अब " + serving + " कर दी हैं।",
        "बदल केला, आता " + serving + " आहेत.",
      )
    : tr(
        "That’s " + serving + " on your list.",
        "ठीक है, अब आपकी लिस्ट में " + serving + " है।",
        "ठीक आहे, यादीत आता " + serving + " आहे.",
      );
  if (
    pair &&
    !memory.addonOffered &&
    command.op === "add" &&
    !memory.diet &&
    !memory.rejectedDishIds?.includes(pair.id)
  ) {
    memory = { ...memory, addonOffered: true, pendingSide: pair.id };
    const side = label(pair);
    reply +=
      " " +
      tr(
        "Would you like " + side + " with that?",
        "साथ में " + side + " लेंगे?",
        "सोबत " + side + " घ्याल का?",
      );
  }
  return result(reply);
}
