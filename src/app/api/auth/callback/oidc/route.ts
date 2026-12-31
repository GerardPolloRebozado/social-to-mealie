import { auth, loginStore } from "@/auth";

export const GET = (req: Request) =>
  loginStore.run({}, () => auth?.handler(req) ?? new Response(null, { status: 404 }));
