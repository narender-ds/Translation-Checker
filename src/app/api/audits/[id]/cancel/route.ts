import { handle, json } from "@/lib/api";
import { cancelAudit } from "@/lib/runner";

export const runtime = "nodejs";
export const POST = handle(async (_r: Request, { params }: { params: Promise<{ id: string }> }) => json({ cancelled: cancelAudit(Number((await params).id)) }));
