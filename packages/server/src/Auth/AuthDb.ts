import * as Cloudflare from "@alchemy.run/cloudflare";

/** Better Auth's users, accounts and sessions. Alchemy creates and migrates its tables. */
export const AuthDb = Cloudflare.D1.Database("AuthDb");
