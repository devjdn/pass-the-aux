import { exports } from "cloudflare:workers";
import type { RoomCode } from "../../src/lib/room/code";
import type { CreateRoomResponse, ServerMessage } from "../../src/lib/room/protocol";

const NEXT_TIMEOUT_MS = 1_000;
const openSockets = new Set<WebSocket>();

export async function createTestRoom(roomName = "Test Room", hostName = "Host") {
  const response = await exports.default.fetch("https://example.com/api/rooms", {
    method: "POST",
    body: JSON.stringify({ roomName, hostName }),
  });
  if (response.status !== 201) {
    throw new Error(`Room creation failed: ${response.status} ${await response.text()}`);
  }
  return (await response.json()) as CreateRoomResponse;
}

export async function connect(code: RoomCode) {
  const response = await exports.default.fetch(`https://example.com/parties/room/${code}`, {
    headers: { Upgrade: "websocket" },
  });
  const ws = response.webSocket;
  if (!ws) throw new Error(`Expected a WebSocket upgrade but got ${response.status}`);
  ws.accept();
  openSockets.add(ws);

  const queue: ServerMessage[] = [];
  let waiting: ((message: ServerMessage) => void) | null = null;

  ws.addEventListener("message", (event) => {
    const message = JSON.parse(event.data as string) as ServerMessage;
    if (waiting) {
      const resolve = waiting;
      waiting = null;
      resolve(message);
    } else {
      queue.push(message);
    }
  });

  const closed = new Promise<{ code: number; reason: string }>((resolve) => {
    ws.addEventListener("close", (event) => resolve({ code: event.code, reason: event.reason }));
  });

  const next = () =>
    new Promise<ServerMessage>((resolve, reject) => {
      const queued = queue.shift();
      if (queued) {
        resolve(queued);
        return;
      }
      const timer = setTimeout(() => {
        waiting = null;
        reject(new Error("Timed out waiting for a server message"));
      }, NEXT_TIMEOUT_MS);
      waiting = (message) => {
        clearTimeout(timer);
        resolve(message);
      };
    });

  const expectNext = async <T extends ServerMessage["type"]>(type: T) => {
    const message = await next();
    if (message.type !== type) {
      throw new Error(`Expected "${type}" but got ${JSON.stringify(message)}`);
    }
    return message as Extract<ServerMessage, { type: T }>;
  };

  return {
    send: (message: unknown) => ws.send(JSON.stringify(message)),
    next,
    expectNext,
    closed,
  };
}

export function closeAllSockets() {
  for (const ws of openSockets) {
    try {
      ws.close();
    } catch {
      // already closed
    }
  }
  openSockets.clear();
}
