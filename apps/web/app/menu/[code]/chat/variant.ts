export const defaultVariant = "live";
export const engines = {
  live: "Gemini Live",
  flash: "Gemini Flash-Lite + WaveNet",
  classic: "Original waiter",
} as const;
export type EngineName = keyof typeof engines;
