"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { mobile10, zapCallConfig, zapClickCall, ZAPCALL_CLI } from "@/lib/zapcall";
import { CALL_SOURCES, FOLLOW_UPS, FOLLOW_UP_REASON, type CallSource, type FollowUp } from "@/lib/call-sources";

export interface StartCallResult {
  ok: boolean;
  /** true = click-to-call can't be used right now — the client opens the phone's own dialer instead. */
  fallback?: boolean;
  message: string;
  /** The Call Log row — the client opens the remarks popup for it. */
  callId?: number;
  farmerName?: string | null;
}

export interface StartCallInput {
  phone: string;
  source?: CallSource;
  farmerId?: number | null; campaignId?: number | null; memberId?: number | null; actionId?: number | null; visitId?: number | null;
}

const mask = (d: string) => `${d.slice(0, 2)}xxxxxx${d.slice(-2)}`;
const int = (x: unknown) => (Number.isInteger(x) ? (x as number) : null);

/** Find the farmer a call is about: explicit id → campaign member → action → by mobile. */
async function resolveFarmer(input: StartCallInput, b: string) {
  let farmerId = int(input.farmerId);
  let campaignId = int(input.campaignId);
  const memberId = int(input.memberId);
  const actionId = int(input.actionId);
  if (memberId) {
    const m = await prisma.campaignMember.findUnique({ where: { id: memberId }, select: { farmerId: true, campaignId: true } });
    if (m) { farmerId = farmerId ?? m.farmerId; campaignId = campaignId ?? m.campaignId; }
  }
  if (!farmerId && actionId) {
    const a = await prisma.action.findUnique({ where: { id: actionId }, select: { farmerId: true } });
    farmerId = a?.farmerId ?? null;
  }
  const sel = { id: true, name: true, storeId: true } as const;
  let farmer = farmerId ? await prisma.farmer.findUnique({ where: { id: farmerId }, select: sel }) : null;
  if (!farmer) {
    farmer = await prisma.farmer.findFirst({ where: { source: "REAL", mobile: { in: [b, `91${b}`, `+91${b}`, `0${b}`] } }, select: sel, orderBy: { id: "asc" } });
  }
  return { farmer, campaignId, memberId, actionId };
}

/**
 * Click-to-call: rings the logged-in user's own mobile (User.mobile) and, once they answer, connects
 * them to `phone`. Every call is saved as a CallLog row (farmer, caller, source page) — including calls
 * that fall back to the phone's own dialer — and the client then asks for remarks / follow-up.
 */
export async function startClickCall(input: StartCallInput): Promise<StartCallResult> {
  const session = await getSession();
  if (!session) return { ok: false, message: "Please sign in again." };
  const b = mobile10(input?.phone);
  if (!b) return { ok: false, fallback: true, message: "Click-to-call only works for Indian mobile numbers — opening your phone's dialer." };

  const source: CallSource = CALL_SOURCES.includes(input.source as CallSource) && input.source !== "LEGACY" ? input.source! : "FARMER_PROFILE";
  const me = await prisma.user.findUnique({ where: { id: session.userId }, select: { name: true, employeeCode: true, mobile: true } });
  const a = mobile10(me?.mobile);
  if (a && a === b) return { ok: false, message: "That's your own number." };
  const { farmer, campaignId, memberId, actionId } = await resolveFarmer(input, b);

  const base = {
    farmerId: farmer?.id ?? null, farmerName: farmer?.name ?? null, mobile: b, source,
    campaignId, memberId, actionId, visitId: int(input.visitId), storeId: farmer?.storeId ?? null,
    userId: session.userId, callerName: me?.name ?? session.name, callerCode: me?.employeeCode ?? null, callerMobile: a,
  };

  // Can't ring the employee → the phone's own dialer places the call; still logged so history is complete.
  const fallbackMsg = !zapCallConfig().ready
    ? "Click-to-call isn't set up yet — opening your phone's dialer."
    : !a
      ? me?.mobile?.replace(/\D/g, "")
        ? "Click-to-call can only ring an Indian mobile, and the number on your profile isn't one — ask the admin to update it. Opening your phone's dialer instead."
        : "Your mobile number isn't on your profile, so the system can't ring you — ask the admin to add it. Opening your phone's dialer instead."
      : null;
  if (fallbackMsg) {
    const log = await prisma.callLog.create({ data: { ...base, status: "DIALER" }, select: { id: true } }).catch(() => null);
    return { ok: false, fallback: true, message: fallbackMsg, callId: log?.id, farmerName: farmer?.name ?? null };
  }

  const r = await zapClickCall(a!, b);
  const log = await prisma.callLog.create({
    data: { ...base, status: r.ok ? "ACCEPTED" : "FAILED", reqId: r.reqId, gatewayReply: r.raw || null, error: r.ok ? null : (r.error ?? null) },
    select: { id: true },
  }).catch(() => null);
  const actor = me?.name ? `${me.name}${me.employeeCode ? ` (${me.employeeCode})` : ""}` : session.name;
  await logAudit("Call", r.ok ? "CALL" : "CALL_FAILED",
    `Click-to-call ${mask(a!)} → ${b}${farmer ? ` · farmer #${farmer.id}` : ""}${campaignId ? ` · campaign #${campaignId}` : ""} · ${source} · call log #${log?.id ?? "?"} · req ${r.reqId} · ${r.ok ? "accepted" : "failed"}${r.raw ? ` · gateway: ${r.raw}` : r.error ? ` · ${r.error}` : ""}`,
    actor);

  if (!r.ok) return { ok: false, message: `Call couldn't be placed: ${r.error ?? "unknown error"}` };
  return { ok: true, callId: log?.id, farmerName: farmer?.name ?? null, message: `Your phone (${mask(a!)}) will ring from ${ZAPCALL_CLI} — pick up and you'll be connected to ${b}. The call is recorded.` };
}

/**
 * Save the officer's remarks + follow-up for a call (the popup after calling, or later from the farmer's
 * call history). A follow-up date creates — or updates — an Action Registry task for the farmer's store.
 * Only the person who made the call, or a System / Central admin, may edit it.
 */
export async function saveCallRemarks(callId: number, input: { remarks?: string; followUp?: string; followUpDate?: string | null }): Promise<{ ok: boolean; error?: string; actionCreated?: boolean }> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Please sign in again." };
  if (!Number.isInteger(callId)) return { ok: false, error: "Unknown call." };
  const log = await prisma.callLog.findUnique({ where: { id: callId } });
  if (!log) return { ok: false, error: "Unknown call." };
  const admin = session.roleKey === "sysadmin" || session.roleKey === "central";
  if (log.userId !== session.userId && !admin) return { ok: false, error: "Only the person who made this call can add its remarks." };

  const remarks = (input.remarks ?? "").trim().slice(0, 2000) || null;
  const followUp: FollowUp = FOLLOW_UPS.includes(input.followUp as FollowUp) ? (input.followUp as FollowUp) : "NONE";
  const dateStr = followUp !== "NONE" && input.followUpDate && /^\d{4}-\d{2}-\d{2}$/.test(input.followUpDate) ? input.followUpDate : null;
  const followUpDate = dateStr ? new Date(`${dateStr}T00:00:00Z`) : null;
  if (!remarks && followUp === "NONE") return { ok: false, error: "Type a remark or pick a follow-up." };

  const me = await prisma.user.findUnique({ where: { id: session.userId }, select: { name: true, employeeCode: true } });
  let followUpActionId = log.followUpActionId;
  let actionCreated = false;
  if (followUpDate && log.farmerId) {
    const note = [`From a call on ${new Date(log.createdAt.getTime() + 330 * 60000).toISOString().slice(0, 16).replace("T", " ")} IST by ${log.callerName ?? "an officer"}`, remarks].filter(Boolean).join(" — ").slice(0, 2000);
    const existing = followUpActionId ? await prisma.action.findUnique({ where: { id: followUpActionId }, select: { id: true, status: true } }) : null;
    if (existing && existing.status === "OPEN") {
      await prisma.action.update({ where: { id: existing.id }, data: { dueDate: followUpDate, reason: FOLLOW_UP_REASON[followUp], note } });
    } else if (!existing) {
      const act = await prisma.action.create({
        data: { farmerId: log.farmerId, storeId: log.storeId, dueDate: followUpDate, reason: FOLLOW_UP_REASON[followUp], note, status: "OPEN", createdByName: me?.name ?? session.name, createdByCode: me?.employeeCode ?? null },
        select: { id: true },
      });
      followUpActionId = act.id;
      actionCreated = true;
    }
  }
  await prisma.callLog.update({
    where: { id: callId },
    data: { remarks, followUp, followUpDate, followUpActionId, remarksAt: new Date(), remarksBy: me?.name ?? session.name },
  });
  if (actionCreated) revalidatePath("/action-registry");
  if (log.farmerId) revalidatePath(`/farmers/${log.farmerId}`);
  return { ok: true, actionCreated };
}
