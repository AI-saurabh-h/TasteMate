import { googleProvider, question } from "./google-provider";

beforeEach(() => {
  process.env.GEMINI_API_KEY = "private-test";
  process.env.GOOGLE_TTS_API_KEY = "voice-test";
});
afterEach(() => {
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_TTS_API_KEY;
});
test("only single-use Live credentials leave the server", async () => {
  const provider = googleProvider(async (url, init) => {
    expect(String(url)).toMatch(/v1beta\/auth_tokens$/);
    const config = JSON.parse(String(init?.body));
    expect(config.uses).toBe(1);
    expect(config.bidiGenerateContentSetup.realtimeInputConfig).toMatchObject({
      automaticActivityDetection: {
        startOfSpeechSensitivity: "START_SENSITIVITY_LOW",
        silenceDurationMs: 1800,
      },
      activityHandling: "START_OF_ACTIVITY_INTERRUPTS",
    });
    expect(
      config.bidiGenerateContentSetup.tools[0].functionDeclarations[0].name,
    ).toBe("check_menu");
    return Response.json({ name: "auth_tokens/short" });
  });
  const session = await provider.connect();
  expect(session.token).toBe("auth_tokens/short");
  expect(JSON.stringify(session)).not.toContain("private-test");
});
test.each(["mr", "hi", "en"] as const)(
  "Flash WAV and WaveNet %s",
  async (locale) => {
    const provider = googleProvider(async (url, init) => {
      const body = JSON.parse(String(init?.body));
      if (String(url).includes("generateContent")) {
        const bytes = Buffer.from(
          body.contents[0].parts[1].inlineData.data,
          "base64",
        );
        expect(bytes.toString("ascii", 0, 4)).toBe("RIFF");
        expect(bytes.readUInt32LE(24)).toBe(16000);
        expect(bytes.readUInt32LE(40)).toBe(6400);
        return Response.json({
          candidates: [
            {
              content: {
                parts: [{ text: JSON.stringify({ locale, text: "Samosa?" }) }],
              },
            },
          ],
        });
      }
      expect(body.voice.name).toBe(locale + "-IN-Wavenet-A");
      expect(body.input.text).toContain("80");
      expect(new Headers(init?.headers).get("x-goog-api-key")).toBe(
        "voice-test",
      );
      return Response.json({ audioContent: "AAAA" });
    });
    const result = await provider.recognize(new ArrayBuffer(6400));
    expect(result.locale).toBe(locale);
    expect(await provider.speak("₹80", result.locale)).toBe("AAAA");
  },
);
test("rejects unknown languages, silence and failed credentials", async () => {
  expect(() => question({ locale: "fr", text: "test" })).toThrow();
  expect(() => question({ locale: "en", text: " " })).toThrow();
  await expect(
    googleProvider(async () => new Response(null, { status: 403 })).connect(),
  ).rejects.toThrow();
});
