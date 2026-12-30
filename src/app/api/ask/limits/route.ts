import { handleLimitsRequest } from "@/lib/ask/handler";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handleLimitsRequest(req);
}
