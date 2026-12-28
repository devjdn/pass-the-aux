import { PUBLIC_PARTY_HOST } from "$app/env/public";
import type { CreateRoomResponse } from "#lib/room/protocol.ts";
import { saveSession } from "./room.svelte";

export async function createRoom(roomName: string, hostName: string) {
  const protocol = PUBLIC_PARTY_HOST.startsWith("localhost") ? "http" : "https";

  const response = await fetch(`${protocol}://${PUBLIC_PARTY_HOST}/api/rooms`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ roomName, hostName }),
  });
  if (!response.ok) throw new Error(`Create failed (${response.status})`);

  const { code, credentials }: CreateRoomResponse = await response.json();
  saveSession(code, { name: hostName, token: credentials.token });
  return code;
}
