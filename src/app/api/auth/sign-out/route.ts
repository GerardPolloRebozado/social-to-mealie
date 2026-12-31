import { auth } from "@/auth";

export const POST = (req: Request) => auth?.handler(req) ?? new Response(null, { status: 404 });
