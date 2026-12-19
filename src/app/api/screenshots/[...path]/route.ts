import fs from "node:fs";
import path from "node:path";
import { dataDir } from "@/lib/db";

export const runtime = "nodejs";
export async function GET(_r: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const root = path.join(dataDir(), "screenshots");
  const file = path.resolve(root, ...(await params).path);
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(fs.readFileSync(file)), { headers: { "content-type": "image/png", "cache-control": "public, max-age=3600" } });
}
