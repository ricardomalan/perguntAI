import { handleAskRequest } from "@/lib/ask/handler";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return handleAskRequest(req);
}
