import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { authEnabled, getSession } from "@/auth";
import { findMealieOwnerByKey } from "@/lib/mealie-users";

export async function proxy(req: NextRequest) {
  if (!authEnabled) return NextResponse.next();
  const { pathname, search } = req.nextUrl;

  // The iOS Shortcut can't log in, so the import endpoint also accepts the user's own Mealie API key.
  if (pathname.startsWith("/api/get-url") && (await findMealieOwnerByKey(req.headers))) {
    return NextResponse.next();
  }

  // The login cookie is also sent from other sites on the same domain, so refuse API calls that come from them.
  const origin = req.headers.get("origin");
  if (pathname.startsWith("/api/") && origin && origin !== new URL(process.env.AUTH_URL ?? "").origin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (await getSession(req.headers)) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const signInUrl = new URL("/signin", process.env.AUTH_URL);
  signInUrl.searchParams.set("callbackUrl", pathname + search);
  return NextResponse.redirect(signInUrl);
}

export const config = {
  matcher: [
    "/((?!api/auth|signin|_next/static|_next/image|favicon.ico|manifest.webmanifest|.*\\.(?:png|jpg|jpeg|svg|ico|webp|json)$).*)",
  ],
};
