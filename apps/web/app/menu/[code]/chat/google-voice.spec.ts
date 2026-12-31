import { googleVoice, onlyStops } from "./google-voice";
import { googleTurn, startGoogleLive } from "./google-actions";
jest.mock("./google-actions", () => ({
  startGoogleLive: jest.fn(),
  googleTurn: jest.fn(),
}));

const settle = () => new Promise((resolve) => setImmediate(resolve));
const start = jest.fn(),
  stop = jest.fn(),
  release = jest.fn();
const gain = { value: 1 };
const played = jest.fn();
let push: (v: object) => void;
let mic: (frame: ArrayBuffer) => void;
const send = jest.fn();
beforeEach(() => {
  jest.clearAllMocks();
  gain.value = 1;
  jest
    .mocked(startGoogleLive)
    .mockResolvedValue({ token: "auth_tokens/test", model: "models/test" });
  jest.mocked(googleTurn).mockResolvedValue({
    reply: "वडापाव ₹65",
    status: 200,
    locale: "mr",
    text: "वडापाव कितीला?",
    cards: undefined,
    audio: "AAAA",
  });
  class Socket {
    static OPEN = 1;
    readyState = 1;
    send = send;
    close = jest.fn();
    onmessage!: (event: { data: string }) => void;
    constructor() {
      push = (v) => this.onmessage({ data: JSON.stringify(v) });
    }
  }
  class Context {
    audioWorklet = { addModule: async () => {} };
    async resume() {}
    async close() {}
    createMediaStreamSource() {
      return { connect: jest.fn(), disconnect: jest.fn() };
    }
    createBuffer() {
      return { getChannelData: () => new Float32Array(10) };
    }
    createGain() {
      return { gain, connect: jest.fn() };
    }
    createBufferSource() {
      return {
        start() {
          played(this.buffer);
          start();
        },
        stop,
        connect: jest.fn(),
        buffer: undefined,
      };
    }
    async decodeAudioData(data: { from?: string }) {
      return { ...this.createBuffer(), from: data.from };
    }
  }
  class Node {
    port: { onmessage: (event: { data: ArrayBuffer }) => void } = {
      onmessage: () => {},
    };
    constructor() {
      mic = (frame) => this.port.onmessage({ data: frame });
    }
    connect() {}
    disconnect() {}
  }
  Object.assign(globalThis, {
    fetch: async (from: string) => ({
      ok: true,
      arrayBuffer: async () => ({ from }),
    }),
    window: globalThis,
    AudioContext: Context,
    WebSocket: Socket,
    AudioWorkletNode: Node,
  });
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: async () => ({ getTracks: () => [{ stop: release }] }),
    },
  });
});
afterEach(() => Reflect.deleteProperty(globalThis, "window"));
test.each([true, false])(
  "Live waits for checked menu and matching audio %s",
  async (matches) => {
    const show = jest.fn();
    const voice = googleVoice("code", true, jest.fn(), jest.fn(), show);
    try {
      voice.listen();
      await settle();
      push({ setupComplete: {} });
      push({
        toolCall: {
          functionCalls: [
            {
              name: "check_menu",
              id: "t1",
              args: { locale: "mr", text: "वडापाव कितीला?" },
            },
          ],
        },
      });
      push({ serverContent: { turnComplete: true } });
      await settle();
      expect(show).toHaveBeenCalled();
      expect(send.mock.calls[0][0]).toContain("वडापाव ₹65");
      push({
        serverContent: {
          modelTurn: {
            parts: [{ inlineData: { mimeType: "audio/pcm", data: "AAA=" } }],
          },
          outputTranscription: { text: matches ? "वडापाव 65" : "वडापाव 85" },
        },
      });
      expect(start).not.toHaveBeenCalled();
      push({ serverContent: { turnComplete: true } });
      expect(start).toHaveBeenCalledTimes(matches ? 1 : 0);
      push({ serverContent: { interrupted: true } });
      expect(stop).toHaveBeenCalledTimes(matches ? 1 : 0);
    } finally {
      voice.stop();
    }
    expect(release).toHaveBeenCalled();
  },
);
test("Flash detects silence and interrupts playback on fresh speech", async () => {
  const voice = googleVoice("code", false, jest.fn(), jest.fn(), jest.fn());
  try {
    voice.listen();
    await settle();
    const speak = () => {
      for (let i = 0; i < 6; i++) mic(new Int16Array(640).fill(1000).buffer);
    };
    speak();
    for (let i = 0; i < 16; i++) mic(new ArrayBuffer(1280));
    await settle();
    expect(googleTurn).toHaveBeenCalledWith("code", expect.any(FormData));
    expect(start).toHaveBeenCalledTimes(1);
    speak();
    expect(stop).toHaveBeenCalledTimes(1);
  } finally {
    voice.stop();
  }
});

test("Live plays a checked first sentence while preparing the next, then drops interrupted audio", async () => {
  jest.mocked(googleTurn).mockResolvedValueOnce({
    status: 200,
    text: "मीठा?",
    locale: "hi",
    reply: "जलेबी लीजिए। बाहर से कुरकुरी है।",
    cards: undefined,
    audio: undefined,
  });
  const voice = googleVoice("code", true, jest.fn(), jest.fn(), jest.fn());
  try {
    voice.listen();
    await settle();
    push({ setupComplete: {} });
    push({
      toolCall: {
        functionCalls: [
          {
            id: "guest",
            name: "check_menu",
            args: { locale: "hi", text: "मीठा?" },
          },
        ],
      },
    });
    await settle();
    expect(send.mock.calls[0][0]).toContain("जलेबी लीजिए।");
    expect(send.mock.calls[0][0]).not.toContain("कुरकुरी");
    const segment = (text: string) =>
      push({
        serverContent: {
          turnComplete: true,
          outputTranscription: { text },
          modelTurn: {
            parts: [{ inlineData: { mimeType: "audio/pcm", data: "AAA=" } }],
          },
        },
      });
    segment("जलेबी लीजिए।");
    expect(start).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[1][0]).toContain("बाहर से कुरकुरी है।");
    for (let i = 0; i < 3; i++) mic(new Int16Array(640).fill(1000).buffer);
    expect(stop).not.toHaveBeenCalled();
    push({ voiceActivity: { type: "ACTIVITY_START" } });
    expect(stop).toHaveBeenCalledTimes(1);
    segment("बाहर से कुरकुरी है।");
    expect(start).toHaveBeenCalledTimes(1);
  } finally {
    voice.stop();
  }
});
test("slow Live lookup plays the recorded line in the guest language and cancels it on interruption", async () => {
  jest.useFakeTimers({ doNotFake: ["setImmediate"] });
  jest.mocked(googleTurn).mockImplementationOnce(() => new Promise(() => {}));
  const voice = googleVoice("code", true, jest.fn(), jest.fn(), jest.fn());
  try {
    voice.listen();
    await settle();
    push({ setupComplete: {} });
    push({
      toolCall: {
        functionCalls: [
          {
            id: "q",
            name: "check_menu",
            args: { locale: "mr", text: "गोड आहे का?" },
          },
        ],
      },
    });
    jest.advanceTimersByTime(500);
    expect(start).not.toHaveBeenCalled();
    jest.advanceTimersByTime(400);
    expect(start).toHaveBeenCalledTimes(1);
    expect(played.mock.lastCall[0].from).toBe("/voice/mr-1.wav");
    push({ serverContent: { interrupted: true } });
    expect(stop).toHaveBeenCalledTimes(1);
  } finally {
    voice.stop();
    jest.useRealTimers();
  }
});

test("Live keeps up to four seconds of microphone input during connection", async () => {
  const voice = googleVoice("code", true, jest.fn(), jest.fn(), jest.fn());
  try {
    voice.listen();
    await settle();
    for (let i = 0; i < 102; i++) mic(new Int16Array(640).fill(i).buffer);
    expect(send).not.toHaveBeenCalled();
    push({ setupComplete: {} });
    expect(send).toHaveBeenCalledTimes(100);
    const data = JSON.parse(send.mock.calls[0][0]).realtimeInput.audio.data;
    expect(Buffer.from(data, "base64").readInt16LE()).toBe(0);
    mic(new ArrayBuffer(1280));
    expect(send).toHaveBeenCalledTimes(101);
  } finally {
    voice.stop();
  }
});

test("silent input gives an actionable warning which clears when speech returns", async () => {
  jest.useFakeTimers({ doNotFake: ["setImmediate"] });
  const status = jest.fn(),
    level = jest.fn();
  const voice = googleVoice(
    "code",
    true,
    status,
    jest.fn(),
    jest.fn(),
    undefined,
    level,
  );
  try {
    voice.listen();
    await settle();
    push({ setupComplete: {} });
    mic(new ArrayBuffer(1280));
    jest.advanceTimersByTime(5500);
    expect(status).toHaveBeenLastCalledWith(
      expect.stringContaining("No microphone input"),
    );
    expect(level).toHaveBeenLastCalledWith(0);
    mic(new Int16Array(640).fill(1500).buffer);
    expect(level).toHaveBeenLastCalledWith(0.5);
    expect(status).toHaveBeenLastCalledWith("Listening…");
    push({ serverContent: { inputTranscription: { text: "hello" } } });
    expect(status).toHaveBeenLastCalledWith("Hearing you…");
    voice.stop();
    expect(jest.getTimerCount()).toBe(0);
  } finally {
    voice.stop();
    jest.useRealTimers();
  }
});

test("switching microphones releases the previous track and preserves Live", async () => {
  const finished = jest.fn();
  const voice = googleVoice("code", true, jest.fn(), finished, jest.fn());
  try {
    voice.listen();
    await settle();
    push({ setupComplete: {} });
    const getMic = jest.spyOn(navigator.mediaDevices, "getUserMedia");
    await voice.switchMic("headset");
    expect(getMic).toHaveBeenCalledWith({
      audio: expect.objectContaining({ deviceId: { exact: "headset" } }),
    });
    expect(release).toHaveBeenCalledTimes(1);
    expect(startGoogleLive).toHaveBeenCalledTimes(1);
    mic(new Int16Array(640).fill(1000).buffer);
    expect(send).toHaveBeenCalledTimes(1);
    expect(finished).not.toHaveBeenCalled();
  } finally {
    voice.stop();
  }
  expect(release).toHaveBeenCalledTimes(2);
});

test("normal silent microphone frames do not report a disconnected microphone", async () => {
  jest.useFakeTimers({ doNotFake: ["setImmediate"] });
  const status = jest.fn();
  const voice = googleVoice("code", true, status, jest.fn(), jest.fn());
  try {
    voice.listen();
    await settle();
    push({ setupComplete: {} });
    for (let i = 0; i < 10; i++) {
      mic(new ArrayBuffer(1280));
      jest.advanceTimersByTime(1000);
    }
    expect(status).not.toHaveBeenCalledWith(
      expect.stringContaining("No microphone input"),
    );
  } finally {
    voice.stop();
    jest.useRealTimers();
  }
});

test("missing approved audio reports unavailable without switching to a browser voice", async () => {
  jest.mocked(googleTurn).mockResolvedValueOnce({
    status: 200,
    reply: "Jalebi for 90 rupees.",
    locale: "en",
    text: "Sweet?",
    cards: undefined,
    audio: undefined,
  });
  const speak = jest.fn(),
    cancel = jest.fn(),
    finish = jest.fn();
  Object.assign(globalThis, {
    speechSynthesis: { speak, cancel, getVoices: () => [] },
    SpeechSynthesisUtterance: class {
      constructor(public text: string) {}
    },
  });
  const status = jest.fn();
  const voice = googleVoice("code", true, status, finish, jest.fn());
  try {
    voice.listen();
    await settle();
    push({ setupComplete: {} });
    const call = {
      toolCall: {
        functionCalls: [
          {
            id: "q",
            name: "check_menu",
            args: { locale: "en", text: "Something sweet?" },
          },
        ],
      },
    };
    push(call);
    await settle();
    push(call);
    expect(finish).not.toHaveBeenCalled();
    expect(googleTurn).toHaveBeenCalledTimes(1);
    push({
      serverContent: {
        turnComplete: true,
        outputTranscription: { text: "wrong price" },
      },
    });
    expect(speak).not.toHaveBeenCalled();
    expect(status).toHaveBeenLastCalledWith("Preparing voice…");
    expect(send.mock.lastCall[0]).toContain("READ_NEXT Jalebi for 90 rupees.");
    push({ serverContent: { turnComplete: true } });
    expect(status).toHaveBeenLastCalledWith(
      "Voice audio unavailable. Please retry your question.",
    );
    expect(finish).not.toHaveBeenCalled();
  } finally {
    voice.stop();
    Reflect.deleteProperty(globalThis, "speechSynthesis");
    Reflect.deleteProperty(globalThis, "SpeechSynthesisUtterance");
  }
});

test("rejected Live speech uses prepared neural audio when available", async () => {
  const finish = jest.fn();
  const voice = googleVoice("code", true, jest.fn(), finish, jest.fn());
  try {
    voice.listen();
    await settle();
    push({ setupComplete: {} });
    push({
      toolCall: {
        functionCalls: [
          {
            id: "q",
            name: "check_menu",
            args: { locale: "en", text: "Sweet?" },
          },
        ],
      },
    });
    await settle();
    push({
      serverContent: {
        turnComplete: true,
        outputTranscription: { text: "mismatch" },
      },
    });
    await settle();
    expect(start).toHaveBeenCalledTimes(1);
    expect(finish).not.toHaveBeenCalled();
  } finally {
    voice.stop();
  }
});

test("a misread later sentence is read again without repeating the first", async () => {
  jest.mocked(googleTurn).mockResolvedValueOnce({
    status: 200,
    reply: "Try Naan for ₹55. Vada Pav is ₹65.",
    locale: "en",
    text: "No paneer?",
    cards: undefined,
    audio: "AAAA",
  });
  const voice = googleVoice("code", true, jest.fn(), jest.fn(), jest.fn());
  const segment = (text: string) =>
    push({
      serverContent: {
        turnComplete: true,
        outputTranscription: { text },
        modelTurn: {
          parts: [{ inlineData: { mimeType: "audio/pcm", data: "AAA=" } }],
        },
      },
    });
  try {
    voice.listen();
    await settle();
    push({ setupComplete: {} });
    push({
      toolCall: {
        functionCalls: [
          {
            id: "q",
            name: "check_menu",
            args: { locale: "en", text: "No paneer?" },
          },
        ],
      },
    });
    await settle();
    segment("Try Naan for fifty-five rupees.");
    expect(start).toHaveBeenCalledTimes(1);
    segment("Vada Pav is ₹85.");
    await settle();
    expect(stop).not.toHaveBeenCalled();
    expect(start).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(3);
    expect(send.mock.lastCall[0]).toContain("READ_NEXT Vada Pav is ₹65.");
    segment("Vada Pav is ₹85.");
    await settle();
    // The second failure falls back to the prepared audio.
    expect(send).toHaveBeenCalledTimes(3);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledTimes(2);
  } finally {
    voice.stop();
  }
});

describe("talking over a reply", () => {
  const status = jest.fn();
  let voice: ReturnType<typeof googleVoice>;
  const ask = (text: string) =>
    push({
      toolCall: {
        functionCalls: [
          { id: "q", name: "check_menu", args: { locale: "en", text } },
        ],
      },
    });
  beforeEach(async () => {
    jest.useFakeTimers({ doNotFake: ["setImmediate"] });
    jest.mocked(googleTurn).mockResolvedValue({
      status: 200,
      reply: "Vada Pav is ₹65.",
      locale: "en",
      text: "Price?",
      cards: undefined,
      audio: undefined,
    });
    voice = googleVoice("code", true, status, jest.fn(), jest.fn());
    voice.listen();
    await settle();
    push({ setupComplete: {} });
    ask("Price?");
    await settle();
    push({
      serverContent: {
        turnComplete: true,
        outputTranscription: { text: "Vada Pav is ₹65." },
        modelTurn: {
          parts: [{ inlineData: { mimeType: "audio/pcm", data: "AAA=" } }],
        },
      },
    });
    expect(start).toHaveBeenCalledTimes(1);
  });
  afterEach(() => {
    voice.stop();
    jest.useRealTimers();
  });
  const talk = () => {
    for (let i = 0; i < 25; i++) mic(new ArrayBuffer(1280));
    for (let i = 0; i < 4; i++) mic(new Int16Array(640).fill(400).buffer);
  };

  test("lowers the reply at once and stops it when speech is confirmed", () => {
    talk();
    expect(gain.value).toBeLessThan(0.5);
    expect(stop).not.toHaveBeenCalled();
    push({ voiceActivity: { type: "ACTIVITY_START" } });
    expect(stop).toHaveBeenCalledTimes(1);
    expect(gain.value).toBe(1);
  });

  test("returns to full volume when the sound was not speech", () => {
    talk();
    jest.advanceTimersByTime(1300);
    expect(gain.value).toBe(1);
    expect(stop).not.toHaveBeenCalled();
  });

  test("does not say it missed the guest who is still talking", () => {
    push({ voiceActivity: { type: "ACTIVITY_START" } });
    push({ serverContent: { interrupted: true } });
    push({ serverContent: { turnComplete: true } });
    expect(status).toHaveBeenLastCalledWith("Hearing you…");
  });

  test("only goes quiet when the guest just says stop", async () => {
    push({ voiceActivity: { type: "ACTIVITY_START" } });
    ask("Stop.");
    await settle();
    push({ serverContent: { turnComplete: true } });
    expect(googleTurn).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledTimes(1);
    expect(status).toHaveBeenLastCalledWith("Listening…");
    ask("Something sweet?");
    await settle();
    expect(googleTurn).toHaveBeenCalledTimes(2);
  });
});

test("stop words are only a request to stop on their own", () => {
  for (const text of ["Stop!", "रुको।", "थांबा", "Wait a minute"])
    expect(onlyStops(text)).toBe(true);
  for (const text of ["Stop, I want something sweet", "पनीर बस", "Naan", ""])
    expect(onlyStops(text)).toBe(false);
});
