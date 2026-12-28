import { defineEnvVars } from "@sveltejs/kit/env";

export const variables = defineEnvVars({
  PUBLIC_PARTY_HOST: {
    public: true,
    static: true,
  },
});
