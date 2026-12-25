import { type INestApplication, Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { IdentityStore } from "../identity/identity.store";
import { QrService } from "../qr-menu/qr.service";
import { GuestChatController } from "./chat.controller";
import { GuestSessionStore } from "./session.store";

const sessions = {
  open: jest.fn(),
  begin: jest.fn(),
  finish: jest.fn(),
  abandon: jest.fn(),
  close: jest.fn(),
  eraseReview: jest.fn(),
};
const qr = { read: jest.fn() };
const database = { query: jest.fn() };

@Module({
  controllers: [GuestChatController],
  providers: [
    { provide: GuestSessionStore, useValue: sessions },
    { provide: QrService, useValue: qr },
    { provide: IdentityStore, useValue: { database: async () => database } },
  ],
})
class GuestChatHttpFixture {}

const code = "exampleMenuQr123";
const token = "fixture-session";
const notice = { locale: "mr", consent: false, notice: "v1" };
const question = "काही पदार्थ सुचवा";

describe("Guest chat HTTP boundary", () => {
  let app: INestApplication;
  let endpoint: string;

  beforeAll(async () => {
    app = await NestFactory.create(GuestChatHttpFixture, { logger: false });
    await app.listen(0, "127.0.0.1");
    endpoint = `${await app.getUrl()}/v1/guest/sessions/${code}`;
  });

  afterAll(async () => await app?.close());

  beforeEach(() => {
    jest.resetAllMocks();
    qr.read.mockResolvedValue({ menu: { version: 1 } });
    database.query.mockResolvedValue({ rows: [{ state: "active" }] });
    sessions.abandon.mockResolvedValue(undefined);
  });

  it("keeps a suspended outlet browse-only at the chat boundary", async () => {
    qr.read.mockResolvedValue({
      menu: { version: 1 },
      serviceMode: "browse_only",
    });
    expect((await post("", notice)).status).toBe(403);
    expect(sessions.open).not.toHaveBeenCalled();
  });

  function post(path: string, body: object) {
    return fetch(endpoint + path, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-guest-session": token,
      },
      body: JSON.stringify(body),
    });
  }

  it.each([
    { ...notice, notice: "older" },
    { ...notice, consent: "false" },
    { ...notice, location: "fixture" },
  ])(
    "rejects invalid or extra fields before opening a session (%j)",
    async (input) => {
      expect((await post("", input)).status).toBe(400);
      expect(qr.read).not.toHaveBeenCalled();
      expect(sessions.open).not.toHaveBeenCalled();
    },
  );

  it("requires an active published menu and maps the start limit to 429", async () => {
    qr.read.mockResolvedValueOnce({ menu: null });
    expect((await post("", notice)).status).toBe(404);
    expect(sessions.open).not.toHaveBeenCalled();

    sessions.open.mockResolvedValueOnce(null);
    expect((await post("", notice)).status).toBe(429);
    expect(sessions.open).toHaveBeenCalledWith(code, "mr", false);
  });

  it.each(["   ", "a".repeat(501)])(
    "rejects a blank or oversized question before claiming a turn",
    async (message) => {
      expect((await post("/turn", { message })).status).toBe(400);
      expect(sessions.begin).not.toHaveBeenCalled();
    },
  );

  it("returns the Marathi fallback without forwarding the question to storage", async () => {
    sessions.begin.mockResolvedValue({
      result: "ok",
      turn: "turn",
      locale: "mr",
    });
    sessions.finish.mockResolvedValue(true);
    const response = await post("/turn", { message: question });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      reply: expect.stringContaining("कर्मचाऱ्यांना"),
    });
    expect(sessions.begin).toHaveBeenCalledWith(code, token);
    expect(sessions.finish).toHaveBeenCalledWith(code, token, "turn");
  });

  it("withholds the fallback if the claimed turn closes before completion", async () => {
    sessions.begin.mockResolvedValue({
      result: "ok",
      turn: "turn",
      locale: "mr",
    });
    sessions.finish.mockResolvedValue(false);
    const response = await post("/turn", { message: question });

    expect(response.status).toBe(404);
    expect(await response.json()).not.toHaveProperty("reply");
    expect(sessions.abandon).toHaveBeenCalledWith(code, token, "turn");
  });

  it.each(["pending", "limited"])(
    "keeps a %s turn from reaching the menu or checkpoint",
    async (result) => {
      sessions.begin.mockResolvedValue({ result });
      expect((await post("/turn", { message: question })).status).toBe(429);
      expect(qr.read).not.toHaveBeenCalled();
      expect(sessions.finish).not.toHaveBeenCalled();
    },
  );

  it("accepts a separate review receipt after the menu becomes unavailable", async () => {
    qr.read.mockResolvedValue({ menu: null });
    sessions.eraseReview.mockResolvedValue(true);
    const response = await fetch(endpoint + "/review", {
      method: "DELETE",
      headers: { "x-guest-review": "fixture-receipt" },
    });

    expect(response.status).toBe(204);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(qr.read).not.toHaveBeenCalled();
    expect(sessions.eraseReview).toHaveBeenCalledWith(code, "fixture-receipt");
  });
});
