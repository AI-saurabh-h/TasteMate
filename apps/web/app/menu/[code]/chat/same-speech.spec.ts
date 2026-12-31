import { sameSpeech, spokenNumber } from "./same-speech";

const tikka = "I’d go with Paneer Tikka for ₹220 — firm outside.";
test.each([
  [tikka, "I'd go with Paneer Tikka for ₹220, firm outside"],
  [tikka, "I’d go with Paneer Tikka for 220 rupees — firm outside."],
  [
    tikka,
    "I’d go with Paneer Tikka for two hundred twenty rupees — firm outside.",
  ],
  [
    tikka,
    "I’d go with Paneer Tikka for two hundred and twenty rupees — firm outside.",
  ],
  [tikka, "I’d go with Paneer Tikka for two twenty rupees — firm outside."],
  ["Vada Pav for ₹65.", "Vada Pav for sixty-five rupees."],
  ["Jalebi for 90 rupees.", "Jalebi for ₹90."],
  ["Thali for ₹1,250.", "Thali for one thousand two hundred fifty rupees."],
  ["Chai for ₹12.50.", "Chai for 12.5 rupees."],
  ["It serves 2 people.", "It serves two people."],
  ["वडापाव ₹65", "वडापाव 65।"],
  ["वडापाव ₹65 में है।", "वडापाव पैंसठ रुपये में है।"],
  ["वडापाव ₹65 में है।", "वडापाव ६५ रुपए में है।"],
  ["पनीर टिक्का ₹250 में है।", "पनीर टिक्का ढाई सौ रुपये में है।"],
  ["पनीर टिक्का ₹220 में है।", "पनीर टिक्का दो सौ बीस रुपये में है।"],
  ["वडापाव ₹65 आहे.", "वडापाव पासष्ट रुपये आहे."],
  ["पनीर टिक्का ₹220 आहे.", "पनीर टिक्का दोनशे वीस रुपये आहे."],
  ["पावभाजी ₹150 आहे.", "पावभाजी दीडशे रुपये आहे."],
])("accepts another way to write the number: %s = %s", (expected, heard) => {
  expect(sameSpeech(expected, heard)).toBe(true);
});

test.each([
  [
    tikka,
    "I’d go with Paneer Tikka for two hundred thirty rupees — firm outside.",
  ],
  [tikka, "I’d go with Paneer Tikka for ₹2200 — firm outside."],
  [tikka, "I’d go with Paneer Tikka for 220 dollars — firm outside."],
  [
    tikka,
    "I’d go with Palak Paneer for two hundred twenty rupees — firm outside.",
  ],
  [tikka, "I’d go with Paneer Tikka for ₹220 — firm outside. Enjoy!"],
  [tikka, "I’d go with Paneer Tikka — firm outside."],
  ["Vada Pav for ₹65.", "Vada Pav for one hundred sixty-five rupees."],
  ["Chai for ₹12.50.", "Chai for ₹1250."],
  ["Naan 2 ₹65", "Naan ₹265"],
  ["Naan 2 ₹100", "Naan two hundred rupees"],
  ["It serves 2 people.", "It serves 2 rupees people."],
  ["वडापाव ₹65", "वडापाव 85"],
  ["वडापाव ₹65 आहे.", "वडापाव पंचावन्न रुपये आहे."],
  ["", ""],
])("rejects a changed reply: %s / %s", (expected, heard) => {
  expect(sameSpeech(expected, heard)).toBe(false);
});

test("no spelling stands for two different amounts", () => {
  const seen = new Map<string, number>();
  for (let amount = 1; amount <= 9999; amount++) {
    const spellings = spokenNumber(amount);
    expect(spellings.every(Boolean) && spellings.length).toBeGreaterThan(2);
    for (const spelling of spellings) {
      if ((seen.get(spelling) ?? amount) !== amount)
        throw Error(`${spelling}: ${seen.get(spelling)} and ${amount}`);
      seen.set(spelling, amount);
    }
  }
});
