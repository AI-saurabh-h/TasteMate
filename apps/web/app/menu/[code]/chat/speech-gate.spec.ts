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

test("a quiet, broken voice over a reply opens the gate with its first word", () => {
  const talk = [400, 400, 100, 400, 100, 400];
  const idle = speechGate();
  expect(talk.some((level) => audible(idle(frame(level))))).toBe(false);
  const gate = speechGate();
  for (let i = 0; i < 25; i++) gate(frame(60), true);
  const passed = talk.map((level) => gate(frame(level), true));
  expect(passed.slice(0, -1).some(audible)).toBe(false);
  expect(
    passed[5].filter((buffer) => new Int16Array(buffer)[0] === 400),
  ).toHaveLength(4);
});

test("leftover echo and a short knock do not open the gate over a reply", () => {
  const gate = speechGate();
  for (let i = 0; i < 100; i++)
    expect(audible(gate(frame(i % 3 ? 400 : 100), true))).toBe(false);
  for (let i = 0; i < 3; i++)
    expect(audible(gate(frame(2000), true))).toBe(false);
  for (let i = 0; i < 8; i++)
    expect(audible(gate(frame(200), true))).toBe(false);
});
