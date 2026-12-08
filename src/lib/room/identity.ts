declare const brand: unique symbol;
export type Brand<T, B extends string> = T & { readonly [brand]: B };

/** Used to reference a member anywhere  */
export type MemberId = Brand<string, "MemberId">;

/** Secret to prove membership, not to be shown anywhere */
export type MemberToken = Brand<string, "MemberToken">;

export interface MemberCredentials {
  memberId: MemberId;
  token: MemberToken;
}

export function createCredentials(): MemberCredentials {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return {
    memberId: crypto.randomUUID() as MemberId,
    token: token as MemberToken,
  };
}
