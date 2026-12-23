import { googleVoice, sameSpeech } from "./google-voice";
import { googleTurn, startGoogleLive } from "./google-actions";
jest.mock("./google-actions", () => ({
  startGoogleLive: jest.fn(),
  googleTurn: jest.fn(),
}));

const settle = () => new Promise((resolve) => setImmediate(resolve));
const start = jest.fn(),
  stop = jest.fn(),
  release = jest.fn();
let push: (v: object) => void;
let mic: (frame: ArrayBuffer) => void;
const send = jest.fn();
beforeEach(() => {
  jest.clearAllMocks();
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
      return { connect: jest.fn() };
    }
    createBuffer() {
      return { getChannelData: () => new Float32Array(10) };
    }
    createBufferSource() {
      return { start, stop, connect: jest.fn() };
    }
    async decodeAudioData() {
      return this.createBuffer();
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
test("spoken prices cannot drift", () => {
  expect(sameSpeech("वडापाव ₹65", "वडापाव 65।")).toBe(true);
  expect(sameSpeech("वडापाव ₹65", "वडापाव 85")).toBe(false);
});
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
