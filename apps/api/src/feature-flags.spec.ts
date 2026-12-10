import { isFeatureEnabled as evaluateFlag } from "@tastemate/shared/feature-flags";
import { isFeatureEnabled } from "./feature-flags";

afterEach(() => jest.restoreAllMocks());

it("defaults both flags to off for the API and for empty web config", () => {
  jest.replaceProperty(process, "env", {});
  for (const flag of ["voice_enabled", "text_chat_enabled"]) {
    expect(isFeatureEnabled(flag)).toBe(false);
    expect(evaluateFlag(flag)).toBe(false);
  }
});

it("only enables explicitly true flags", () => {
  jest.replaceProperty(process, "env", {
    VOICE_ENABLED: "true",
    TEXT_CHAT_ENABLED: "1",
  });
  expect(isFeatureEnabled("voice_enabled")).toBe(true);
  expect(isFeatureEnabled("text_chat_enabled")).toBe(false);
  expect(evaluateFlag("text_chat_enabled", { TEXT_CHAT_ENABLED: true })).toBe(
    true,
  );
  expect(evaluateFlag("voice_enabled", { VOICE_ENABLED: "false" })).toBe(false);
});

it("keeps unknown flags off even when config contains their names", () => {
  jest.replaceProperty(process, "env", { UNKNOWN: "true" });
  expect(isFeatureEnabled("unknown")).toBe(false);
  expect(evaluateFlag("toString", { toString: "true" })).toBe(false);
});
