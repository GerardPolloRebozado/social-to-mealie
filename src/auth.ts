import { AsyncLocalStorage } from "node:async_hooks";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { genericOAuth } from "better-auth/plugins";
import { findMealieUserByEmail } from "@/lib/mealie-users";
import type { MealieOwner } from "@/lib/types";

export const authEnabled = Boolean(process.env.AUTH_OIDC_ISSUER);

// Only an explicit "false" turns a check off, so a typo can't.
const isOn = (value?: string) => value?.trim().toLowerCase() !== "false";

// Map each logged-in user to their Mealie user and household.
export const mapUsersEnabled = authEnabled && isOn(process.env.MEALIE_MAP_USERS);

// Mealie also requires this by default.
const requireVerifiedEmail = isOn(process.env.MEALIE_REQUIRE_VERIFIED_EMAIL);

// 48 hours is also Mealie's default (TOKEN_TIME).
const configuredHours = Number(process.env.AUTH_SESSION_HOURS);
const sessionSeconds = (configuredHours > 0 ? configuredHours : 48) * 60 * 60;

// input: false keeps users from setting these themselves.
const mealieField = { type: "string", required: false, input: false } as const;

// The email the provider sent for the login in progress. The stored user can be shared by two
// provider accounts after an email is reassigned, so its email is not safe to read back.
export const loginStore = new AsyncLocalStorage<{ email?: string }>();

const createAuth = () =>
  betterAuth({
    baseURL: process.env.AUTH_URL,
    secret: process.env.AUTH_SECRET,
    onAPIError: { errorURL: "/signin" },
    // Without a database, the session lives in an encrypted cookie.
    account: { storeAccountCookie: false },
    session: {
      expiresIn: sessionSeconds,
      // Both renewals are off, so the limit is counted from login.
      disableSessionRefresh: true,
      cookieCache: { enabled: true, strategy: "jwe", maxAge: sessionSeconds, refreshCache: false },
      additionalFields: {
        mealieUserId: mealieField,
        mealieHouseholdId: mealieField,
        mealieGroupSlug: mealieField,
      },
    },
    user: {
      validateUserInfo: ({ user, source }) => {
        if (mapUsersEnabled && requireVerifiedEmail && source.oauth?.profile?.email_verified !== true) {
          return { error: "EmailNotVerified" };
        }
        const login = loginStore.getStore();
        if (login) login.email = user.email;
      },
    },
    databaseHooks: {
      session: {
        create: {
          // Runs once at login: find the Mealie user, or refuse the login.
          before: async () => {
            if (!mapUsersEnabled) return;
            const email = loginStore.getStore()?.email;
            const mealieUser = email ? await findMealieUserByEmail(email) : null;
            if (!mealieUser) throw new APIError("FORBIDDEN", { code: "NoHousehold" });
            return {
              data: {
                mealieUserId: mealieUser.id,
                mealieHouseholdId: mealieUser.householdId,
                mealieGroupSlug: mealieUser.groupSlug,
              },
            };
          },
        },
      },
    },
    plugins: [
      genericOAuth({
        config: [
          {
            providerId: "oidc",
            discoveryUrl: `${process.env.AUTH_OIDC_ISSUER?.replace(/\/$/, "")}/.well-known/openid-configuration`,
            clientId: process.env.AUTH_OIDC_CLIENT_ID ?? "",
            clientSecret: process.env.AUTH_OIDC_CLIENT_SECRET,
            scopes: ["openid", "profile", "email"],
            requireIdTokenVerification: true,
            // Users are kept in memory between logins, so take the provider's current email each time.
            overrideUserInfo: true,
            disableProviderLogout: true,
          },
        ],
      }),
      nextCookies(),
    ],
  });

export const auth = authEnabled ? createAuth() : null;

export async function getSession(headers: Headers) {
  const result = await auth?.api.getSession({ headers });
  if (!result) return null;
  const { mealieUserId, mealieHouseholdId, mealieGroupSlug } = result.session;
  const owner: MealieOwner | undefined =
    mealieUserId && mealieHouseholdId && mealieGroupSlug
      ? { userId: mealieUserId, householdId: mealieHouseholdId, groupSlug: mealieGroupSlug }
      : undefined;
  // Without a household, recipes would end up in the admin's.
  if (mapUsersEnabled && !owner) return null;
  return { user: result.user, owner };
}
