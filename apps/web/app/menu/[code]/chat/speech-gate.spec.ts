import { speechGate } from "./speech-gate";

const frame = (level: number) => new Int16Array(640).fill(level).buffer;
const audible = (frames: ArrayBuffer[]) =>
  frames.some((buffer) =>
    new Int16Array(buffer).some((sample) => sample !== 0),
  );

test("steady noise and short clatter do not open the microphone gate", () => {
  const gate = speechGate();
  for (let i = 0; i < 100; i++) expect(audible(gate(frame(250)))).toBe(false);
  for (let i = 0; i < 5; i++) expect(audible(gate(frame(2000)))).toBe(false);
  expect(audible(gate(frame(250)))).toBe(false);
});

test("speech preserves its onset and ends despite continuing room noise", () => {
  const gate = speechGate();
  for (let i = 0; i < 50; i++) gate(frame(250));
  for (let i = 0; i < 5; i++) gate(frame(2000));
  expect(
    gate(frame(2000)).filter((buffer) => new Int16Array(buffer)[0] === 2000),
  ).toHaveLength(6);
  for (let i = 0; i < 49; i++) expect(audible(gate(frame(250)))).toBe(true);
  expect(audible(gate(frame(250)))).toBe(false);
  expect(audible(gate(frame(2000)))).toBe(false);
});
