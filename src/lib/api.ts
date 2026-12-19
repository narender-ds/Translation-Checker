import { NextResponse } from "next/server";

export const json = (data: unknown, status = 200) => NextResponse.json(data, { status });

export function handle<A extends unknown[]>(fn: (...a: A) => Promise<Response | NextResponse> | Response | NextResponse) {
  return async (...a: A) => {
    try {
      return await fn(...a);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const status = /not found/i.test(msg) ? 404 : /required|invalid|must|already|pick|duplicate|valid/i.test(msg) ? 400 : 500;
      if (status === 500) console.error(e);
      return json({ error: msg }, status);
    }
  };
}

export const num = (v: string | null | undefined, d?: number) => {
  const n = Number(v);
  return v !== null && v !== undefined && v !== "" && Number.isFinite(n) ? n : d;
};
