import { handle, json, num } from "@/lib/api";
import { dashboardStats } from "@/lib/stats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const GET = handle(async (req: Request) => json(dashboardStats(num(new URL(req.url).searchParams.get("websiteId")) ?? null)));
