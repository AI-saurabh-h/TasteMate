import { GET } from "./route";

it("returns HTTP 200 and a healthy status", async () => {
  const response = GET();

  expect(response.status).toBe(200);
  await expect(response.json()).resolves.toEqual({ status: "ok" });
});
