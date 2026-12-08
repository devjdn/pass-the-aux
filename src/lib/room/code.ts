import type { Brand } from "./identity";

export const ROOM_CODE_LENGTH = 6;

/** No ambiguous chars included, e.g. 0/O or 1/I */
export const ROOM_CODE_CHARS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

/** Matches the normalised code */
export const ROOM_CODE_PATTERN = new RegExp(`^[${ROOM_CODE_CHARS}]{${ROOM_CODE_LENGTH}}$`);

export function normaliseRoomCode(input: string): string {
  return input.trim().toUpperCase();
}

export function isRoomCode(value: string): value is RoomCode {
  return ROOM_CODE_PATTERN.test(value);
}

export type RoomCode = Brand<string, "RoomCode">;

export function parseRoomCode(input: string): RoomCode | null {
  const code = normaliseRoomCode(input);
  return isRoomCode(code) ? code : null;
}

export function generateRoomCode(): RoomCode {
  const bytes = crypto.getRandomValues(new Uint8Array(ROOM_CODE_LENGTH));

  let code = "";
  for (const byte of bytes) {
    code += ROOM_CODE_CHARS[byte % ROOM_CODE_CHARS.length];
  }

  return code as RoomCode;
}
