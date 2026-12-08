import { exports } from "cloudflare:workers";
import { describe, expect, test } from "vitest";
import { isRoomCode } from "../../src/lib/room/code";

const postRooms = (body: unknown) =>
  exports.default.fetch("https://example.com/api/rooms", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const validBody = { roomName: "Friday Night", hostName: "Host" };

describe("POST /api/rooms", () => {
  test("Creates a room and returns its code and the host credentials", async () => {
    const response = await postRooms(validBody);
    expect(response.status).toBe(201);

    const body = (await response.json()) as {
      code: string;
      credentials: { memberId: string; token: string };
    };
    expect(isRoomCode(body.code)).toBe(true);
    expect(body.credentials.memberId).toBeTruthy();
    expect(body.credentials.token).toBeTruthy();
  });

  test.each([
    ["not JSON", "nope"],
    ["missing hostName", { roomName: "Room" }],
    ["missing roomName", { hostName: "Host" }],
    ["roomName not a string", { roomName: 42, hostName: "Host" }],
    ["hostName not a string", { roomName: "Room", hostName: null }],
  ])("Rejects a body that is %s", async (_label, body) => {
    const response = await postRooms(body);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "invalid_request" });
  });

  test.each([
    ["an empty room name", { roomName: "", hostName: "Host" }],
    ["an empty host name", { roomName: "Room", hostName: "" }],
    ["a whitespace-only room name", { roomName: "   ", hostName: "Host" }],
  ])("Rejects %s", async (_label, body) => {
    const response = await postRooms(body);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "invalid_name" });
  });

  test("Gives each room its own code", async () => {
    const first = (await (await postRooms(validBody)).json()) as { code: string };
    const second = (await (await postRooms(validBody)).json()) as { code: string };
    expect(first.code).not.toBe(second.code);
  });
});
