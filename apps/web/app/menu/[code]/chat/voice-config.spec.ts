import { configuredGuestVoice } from "./voice-config";

const configured: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  VOICE_ENABLED: "true",
  VOICE_WORKLOAD_TOKEN: "test-workload",
  VOICE_WEB_TOKEN: "test-web",
};

afterEach(() => jest.restoreAllMocks());

it.each(["VOICE_ENABLED", "VOICE_WORKLOAD_TOKEN", "VOICE_WEB_TOKEN"])(
  "hides guest voice when %s is missing",
  (variable) => {
    jest.replaceProperty(process, "env", {
      ...configured,
      [variable]: undefined,
      VOICE_TURNSTILE_MODE: "mock",
    });
    expect(configuredGuestVoice()).toBeUndefined();
  },
);

it("requires a site key for managed verification", () => {
  jest.replaceProperty(process, "env", { ...configured });
  expect(configuredGuestVoice()).toBeUndefined();
  process.env.VOICE_TURNSTILE_SITE_KEY = "test-site-key";
  expect(configuredGuestVoice()).toEqual({
    mode: "managed",
    siteKey: "test-site-key",
  });
});

it("allows explicitly configured mock verification without a site key", () => {
  jest.replaceProperty(process, "env", {
    ...configured,
    VOICE_TURNSTILE_MODE: "mock",
  });
  expect(configuredGuestVoice()).toEqual({ mode: "mock" });
});
