import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { recomputeSegments } from "@/lib/segment-engine";
import { STATS_TAG } from "@/lib/stats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300; // Vercel Pro

/**
 * Nightly full CRM re-segmentation — called by Vercel Cron (vercel.json, after the ERP sales sync).
 * Lifecycle stages are time-based (New/Recent < 6 months, At Risk 6–12, Lapsed 12+), so they move as
 * days pass even with no new sale. Sales uploads/ERP syncs only re-tag the farmers they touched; this
 * sweep re-tags EVERY farmer so nobody sits on a stale stage. Requires `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return new NextResponse("Unauthorized", { status: 401 });
  }
  const t0 = Date.now();
  try {
    const r = await recomputeSegments();
    revalidateTag(STATS_TAG);
    return NextResponse.json({ ok: true, ms: Date.now() - t0, ...r });
  } catch (e) {
    return NextResponse.json({ ok: false, ms: Date.now() - t0, error: e instanceof Error ? e.message : "Recompute failed" }, { status: 500 });
  }
}
