import { conversation, type Recognition } from "./conversation";

class Mic implements Recognition {
  static latest: Mic;
  lang = "";
  start() {
    Mic.latest = this;
  }
  abort = jest.fn();
  onerror!: Recognition["onerror"];
  onend!: Recognition["onend"];
  onresult!: Recognition["onresult"];
  say(text: string) {
    this.onresult({ results: [[{ transcript: text }]] });
    this.onend();
  }
}
class Utterance {
  constructor(readonly text: string) {}
  onend!: () => void;
}
const speak = jest.fn();
beforeEach(() => {
  speak.mockClear();
  Object.assign(globalThis, {
    window: { speechSynthesis: { speak, cancel: jest.fn() } },
    SpeechSynthesisUtterance: Utterance,
  });
});
afterEach(() => {
  Reflect.deleteProperty(globalThis, "window");
  Reflect.deleteProperty(globalThis, "SpeechSynthesisUtterance");
});
test("listens again only after playback", async () => {
  const ask = jest.fn(async () => "₹90");
  const voice = conversation(Mic, ask, jest.fn(), jest.fn());
  voice.listen();
  const first = Mic.latest;
  first.say("Idli price");
  await Promise.resolve();
  expect(ask).toHaveBeenCalledWith("Idli price");
  expect(Mic.latest).toBe(first);
  const speech: Utterance = speak.mock.calls[0][0];
  expect(speech.text).toBe("90 rupees");
  speech.onend();
  expect(Mic.latest).not.toBe(first);
  voice.stop();
  expect(Mic.latest.abort).toHaveBeenCalled();
});
test("stopping suppresses late audio", async () => {
  const voice = conversation(
    Mic,
    async () => "Late reply",
    jest.fn(),
    jest.fn(),
  );
  voice.listen();
  Mic.latest.say("Samosa");
  voice.stop();
  await Promise.resolve();
  expect(speak).not.toHaveBeenCalled();
});

test("plays server audio before listening and interrupts on stop", async () => {
  const pause = jest.fn();
  const play = jest.fn().mockResolvedValue(undefined);
  const player = { play, pause, onended: () => {} };
  Object.assign(globalThis, { Audio: jest.fn(() => player) });
  try {
    const voice = conversation(
      Mic,
      async () => ({ reply: "Idli", audio: "AAAA" }),
      jest.fn(),
      jest.fn(),
    );
    voice.listen();
    const first = Mic.latest;
    first.say("Idli");
    await Promise.resolve();
    expect(play).toHaveBeenCalled();
    expect(speak).not.toHaveBeenCalled();
    expect(Mic.latest).toBe(first);
    player.onended();
    expect(Mic.latest).not.toBe(first);
    Mic.latest.say("price");
    await Promise.resolve();
    voice.stop();
    expect(pause).toHaveBeenCalled();
  } finally {
    Reflect.deleteProperty(globalThis, "Audio");
  }
});

test.each([
  ["mr-IN", "थांबा।"],
  ["hi-IN", "बंद करो।"],
])("uses %s for input, playback and spoken stop", async (lang, stop) => {
  const ask = jest.fn(async () => "₹65");
  const finish = jest.fn();
  const voice = conversation(Mic, ask, jest.fn(), finish, lang);
  voice.listen();
  expect(Mic.latest.lang).toBe(lang);
  Mic.latest.say("वडा पाव");
  await Promise.resolve();
  const speech = speak.mock.calls[0][0];
  expect(speech.lang).toBe(lang);
  expect(speech.text).toBe("65 रुपये");
  speech.onend();
  Mic.latest.say(stop);
  expect(ask).toHaveBeenCalledTimes(1);
  expect(finish).toHaveBeenCalled();
});
