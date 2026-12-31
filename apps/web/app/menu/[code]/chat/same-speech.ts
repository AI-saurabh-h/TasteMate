// Position n - 1 spells n. "|" separates accepted spellings.
const hindi =
  "एक दो तीन चार पांच|पाच छह|छः|छे सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह|पन्द्रह सोलह सत्रह अठारह उन्नीस बीस इक्कीस बाईस|बाइस तेईस|तेइस चौबीस पच्चीस छब्बीस सत्ताईस|सत्ताइस अट्ठाईस|अट्ठाइस|अठ्ठाईस|अठाईस उनतीस तीस इकतीस|इकत्तीस बत्तीस तैंतीस|तैतीस चौंतीस|चौतीस पैंतीस|पैतीस छत्तीस सैंतीस|सैतीस अड़तीस उनतालीस|उनचालीस चालीस इकतालीस बयालीस|बियालीस तैंतालीस|तैतालीस चौवालीस|चवालीस|चौंवालीस पैंतालीस|पैतालीस छियालीस|छयालीस सैंतालीस|सैतालीस अड़तालीस उनचास पचास इक्यावन बावन तिरपन|तिरेपन चौवन|चौअन पचपन छप्पन सत्तावन अट्ठावन|अठ्ठावन|अठावन उनसठ साठ इकसठ बासठ तिरसठ|तिरेसठ चौंसठ|चौसठ पैंसठ|पैसठ छियासठ|छाछठ सड़सठ|सरसठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर|पिचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्यासी|उनासी अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी|सतासी अट्ठासी|अठ्ठासी|अठासी नवासी नब्बे इक्यानवे|इक्यानबे बानवे|बानबे तिरानवे|तिरानबे चौरानवे|चौरानबे पचानवे|पंचानवे|पंचानबे|पचानबे छियानवे|छियानबे सत्तानवे|सत्तानबे अट्ठानवे|अट्ठानबे|अठ्ठानवे|अठानवे निन्यानवे|निन्यानबे";
const marathi =
  "एक दोन तीन चार पाच सहा सात आठ नऊ दहा अकरा बारा तेरा चौदा पंधरा सोळा सतरा अठरा एकोणीस वीस एकवीस बावीस तेवीस चोवीस पंचवीस सव्वीस सत्तावीस अठ्ठावीस|अट्ठावीस एकोणतीस तीस एकतीस बत्तीस तेहेतीस|तेहतीस चौतीस पस्तीस छत्तीस सदतीस|सदोतीस अडतीस एकोणचाळीस चाळीस एकेचाळीस बेचाळीस त्रेचाळीस चव्वेचाळीस पंचेचाळीस सेहेचाळीस सत्तेचाळीस अठ्ठेचाळीस एकोणपन्नास पन्नास एक्कावन्न बावन्न त्रेपन्न चोपन्न पंचावन्न छप्पन्न सत्तावन्न अठ्ठावन्न एकोणसाठ साठ एकसष्ट बासष्ट त्रेसष्ट चौसष्ट पासष्ट सहासष्ट सदुसष्ट अडुसष्ट एकोणसत्तर सत्तर एकाहत्तर बाहत्तर त्र्याहत्तर चौऱ्याहत्तर पंच्याहत्तर शहात्तर सत्याहत्तर अठ्ठ्याहत्तर एकोणऐंशी ऐंशी एक्याऐंशी ब्याऐंशी त्र्याऐंशी चौऱ्याऐंशी पंच्याऐंशी शहाऐंशी सत्त्याऐंशी अठ्ठ्याऐंशी एकोणनव्वद नव्वद एक्याण्णव ब्याण्णव त्र्याण्णव चौऱ्याण्णव पंच्याण्णव शहाण्णव सत्त्याण्णव अठ्ठ्याण्णव नव्याण्णव";
const units =
  "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(
    " ",
  );
const tens = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const english = [
  ...units,
  ...tens.flatMap((ten) => [
    ten,
    ...units.slice(0, 9).map((unit) => ten + unit),
  ]),
].join(" ");

// Same letters, different encodings: Devanagari digits, nukta, chandrabindu.
function fold(text: string) {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x966))
    .replace(/\u093c/g, "")
    .replace(/\u0901/g, "\u0902")
    .replace(/[<>_]/g, " ")
    .replace(/(\d),(?=\d)/g, "$1");
}
const table = (words: string) =>
  fold(words)
    .split(" ")
    .map((spellings) => spellings.split("|"));
const tables = {
  en: table(english),
  hi: table(hindi),
  mr: table(marathi),
};
type Language = keyof typeof tables;

const join = (left: string[], right: string[]) =>
  left.flatMap((a) => right.map((b) => a + b));

function hundreds(count: number, language: Language) {
  const digit = tables[language][count - 1];
  if (language === "en")
    return [...join(digit, ["hundred"]), ...(count === 1 ? ["ahundred"] : [])];
  if (language === "hi") return join(digit, ["सौ"]);
  return join(digit, ["शे"]);
}

function spell(amount: number, language: Language): string[] {
  const below = tables[language];
  if (amount < 100) return below[amount - 1];
  const found: string[] = [];
  const [scale, name] =
    amount < 1000 ? [100, ""] : [1000, language === "en" ? "thousand" : "हजार"];
  const count = Math.floor(amount / scale);
  const rest = amount % scale;
  const head = name
    ? join(below[count - 1], [name])
    : hundreds(count, language);
  if (!rest) {
    found.push(...head);
    if (language !== "en" && count === 1) found.push(name || "सौ");
    if (language === "mr" && amount === 100) found.push("शंभर");
  } else {
    found.push(...join(head, spell(rest, language)));
    if (language === "en") {
      found.push(...join(join(head, ["and"]), spell(rest, language)));
      // "two twenty" is everyday English for 220.
      if (scale === 100 && rest >= 10)
        found.push(...join(below[count - 1], below[rest - 1]));
    }
  }
  // Half steps have their own words: 150, 250, then "साढ़े तीन सौ" for 350.
  if (language !== "en" && rest === scale / 2) {
    const suffix = name || (language === "hi" ? "सौ" : "शे");
    const half =
      language === "hi" ? ["डेढ", "ढाई", "साढे"] : ["दीड", "अडीच", "साडे"];
    found.push(
      ...(count < 3
        ? [half[count - 1] + suffix]
        : join(join([half[2]], below[count - 1]), [suffix])),
    );
  }
  return found;
}

export function spokenNumber(amount: number) {
  if (!Number.isInteger(amount) || amount < 1 || amount > 9999) return [];
  return (Object.keys(tables) as Language[]).flatMap((language) =>
    spell(amount, language),
  );
}

const rupee = "rupees|rupee|rs|inr|रुपये|रुपए|रुपया|रूपये|रूपए";
// The brackets keep "2 ₹65" from reading as "₹265", and "12.50" from "1250".
const digits = (number: string) =>
  `<${String(Number(number)).replace(".", "_")}>`;
const letters = (text: string) => text.replace(/[^\p{L}\p{M}\p{N}<>_]+/gu, "");

/**
 * Whether the voice said exactly the approved reply. Only the way a number is
 * written may differ: "₹220", "220 rupees" and "two hundred twenty rupees".
 */
export function sameSpeech(expected: string, heard: string) {
  const approved = fold(expected);
  const said = letters(fold(heard).replace(/\d+(?:\.\d+)?/g, digits));
  const numbers = [
    ...approved.matchAll(
      new RegExp(
        `(₹\\s*|(?<![\\p{L}\\p{M}])(?:rs|inr)\\.?\\s*)?(\\d+(?:\\.\\d+)?)(\\s*(?:${rupee})(?![\\p{L}\\p{M}]))?`,
        "gu",
      ),
    ),
  ];
  let pattern = "";
  let end = 0;
  const between = numbers.map((match) => {
    const text = letters(approved.slice(end, match.index));
    end = match.index + match[0].length;
    return text;
  });
  between.push(letters(approved.slice(end)));
  numbers.forEach((match, index) => {
    // Words of two neighbouring numbers could join into a third number.
    const alone =
      (index === 0 || between[index]) &&
      (index === numbers.length - 1 || between[index + 1]);
    const forms = [
      digits(match[2]),
      ...(alone ? spokenNumber(Number(match[2])) : []),
    ].join("|");
    const money = match[1] || match[3] ? `(?:${rupee})?` : "";
    pattern += `${between[index]}${money}(?:${forms})${money}`;
  });
  pattern += between[numbers.length];
  return !!pattern && new RegExp(`^${pattern}$`, "u").test(said);
}
