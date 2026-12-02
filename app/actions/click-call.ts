"use server";

import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { mobile10, zapCallConfig, zapClickCall, ZAPCALL_CLI } from "@/lib/zapcall";

export interface StartCallResult {
  ok: boolean;
  /** true = click-to-call can't be used right now — the client opens the phone's own dialer instead. */
  fallback?: boolean;
  message: string;
}

const mask = (d: string) => `${d.slice(0, 2)}xxxxxx${d.slice(-2)}`;

/**
 * Click-to-call: rings the logged-in user's own mobile (User.mobile) and, once they answer, connects
 * them to `phone`. Every attempt is written to the audit log (entity "Call").
 */
export async function startClickCall(input: { phone: string; farmerId?: number | null; campaignId?: number | null; memberId?: number | null }): Promise<StartCallResult> {
  const session = await getSession();
  if (!session) return { ok: false, message: "Please sign in again." };
  const b = mobile10(input?.phone);
  if (!b) return { ok: false, fallback: true, message: "Click-to-call only works for Indian mobile numbers — opening your phone's dialer." };
  if (!zapCallConfig().ready) return { ok: false, fallback: true, message: "Click-to-call isn't set up yet — opening your phone's dialer." };

  const me = await prisma.user.findUnique({ where: { id: session.userId }, select: { name: true, employeeCode: true, mobile: true } });
  const a = mobile10(me?.mobile);
  if (!a) return { ok: false, fallback: true, message: me?.mobile?.replace(/\D/g, "")
    ? "Click-to-call can only ring an Indian mobile, and the number on your profile isn't one — ask the admin to update it. Opening your phone's dialer instead."
    : "Your mobile number isn't on your profile, so the system can't ring you — ask the admin to add it. Opening your phone's dialer instead." };
  if (a === b) return { ok: false, message: "That's your own number." };

  const r = await zapClickCall(a, b);
  let farmerId = Number.isInteger(input.farmerId) ? input.farmerId! : null;
  let campaignId = Number.isInteger(input.campaignId) ? input.campaignId! : null;
  if (Number.isInteger(input.memberId)) {
    const m = await prisma.campaignMember.findUnique({ where: { id: input.memberId! }, select: { farmerId: true, campaignId: true } });
    if (m) { farmerId = farmerId ?? m.farmerId; campaignId = campaignId ?? m.campaignId; }
  }
  const actor = me?.name ? `${me.name}${me.employeeCode ? ` (${me.employeeCode})` : ""}` : session.name;
  await logAudit("Call", r.ok ? "CALL" : "CALL_FAILED",
    `Click-to-call ${mask(a)} → ${b}${farmerId ? ` · farmer #${farmerId}` : ""}${campaignId ? ` · campaign #${campaignId}` : ""} · req ${r.reqId} · ${r.ok ? "accepted" : "failed"}${r.raw ? ` · gateway: ${r.raw}` : r.error ? ` · ${r.error}` : ""}`,
    actor);

  if (!r.ok) return { ok: false, message: `Call couldn't be placed: ${r.error ?? "unknown error"}` };
  return { ok: true, message: `Your phone (${mask(a)}) will ring from ${ZAPCALL_CLI} — pick up and you'll be connected to ${b}. The call is recorded.` };
}
