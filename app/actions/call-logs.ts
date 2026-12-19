"use server";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { getScope, farmerScopeWhere } from "@/lib/scope";
import { shortStoreName } from "@/lib/store-utils";
import { buildStyledWorkbookB64 } from "@/lib/xlsx-styled";
import { CALL_SOURCES, followUpLabel, sourceLabel, statusLabel, type CallSource } from "@/lib/call-sources";

/* Call Logs — every call to a farmer from Field360 (lib/call-sources.ts for the vocabulary).
   The /call-logs page is for System + Central admins; each farmer's own history shows on Farmer 360. */

const IST_MS = 330 * 60_000;
const YMD = /^\d{4}-\d{2}-\d{2}$/;

export interface CallLogFilters {
  from?: string; to?: string;          // IST dates, inclusive
  source?: string; status?: string;
  userId?: number | null;               // the calling employee
  storeId?: number | null;              // the farmer's home store
  campaignId?: number | null;
  remarks?: "with" | "without" | null;
  q?: string;                           // farmer name / code / mobile
}

export interface CallLogRow {
  id: number; at: string;
  farmerId: number | null; farmerCode: string | null; farmerName: string | null; mobile: string;
  store: string | null; region: string | null;
  userId: number | null; callerName: string | null; callerCode: string | null;
  source: string; sourceLabel: string; campaignId: number | null; campaign: string | null; actionId: number | null; visitId: number | null;
  status: string; statusLabel: string; error: string | null;
  remarks: string | null; followUp: string | null; followUpLabel: string; followUpDate: string | null; followUpActionId: number | null; remarksBy: string | null;
}

async function isCallAdmin(): Promise<boolean> {
  const s = await getSession();
  return !!s && (s.roleKey === "sysadmin" || s.roleKey === "central");
}

function whereOf(f: CallLogFilters): Prisma.CallLogWhereInput {
  const and: Prisma.CallLogWhereInput[] = [];
  if (f.from && YMD.test(f.from)) and.push({ createdAt: { gte: new Date(new Date(`${f.from}T00:00:00Z`).getTime() - IST_MS) } });
  if (f.to && YMD.test(f.to)) and.push({ createdAt: { lt: new Date(new Date(`${f.to}T00:00:00Z`).getTime() - IST_MS + 864e5) } });
  if (f.source && CALL_SOURCES.includes(f.source as CallSource)) and.push({ source: f.source });
  if (f.status && ["ACCEPTED", "FAILED", "DIALER"].includes(f.status)) and.push({ status: f.status });
  if (Number.isInteger(f.userId)) and.push({ userId: f.userId! });
  if (Number.isInteger(f.storeId)) and.push({ storeId: f.storeId! });
  if (Number.isInteger(f.campaignId)) and.push({ campaignId: f.campaignId! });
  if (f.remarks === "with") and.push({ OR: [{ remarks: { not: null } }, { followUp: { notIn: ["NONE"] } }] });
  if (f.remarks === "without") and.push({ remarks: null, OR: [{ followUp: null }, { followUp: "NONE" }] });
  const q = (f.q ?? "").trim();
  if (q) {
    const digits = q.replace(/\D/g, "");
    and.push({ OR: [
      { farmerName: { contains: q, mode: "insensitive" } },
      { farmer: { code: { contains: q, mode: "insensitive" } } },
      ...(digits.length >= 4 ? [{ mobile: { contains: digits } }] : []),
    ] });
  }
  return and.length ? { AND: and } : {};
}

type LogWithFarmer = Prisma.CallLogGetPayload<{ include: { farmer: { select: { code: true } } } }>;

async function toRows(logs: LogWithFarmer[]): Promise<CallLogRow[]> {
  const storeIds = [...new Set(logs.map((l) => l.storeId).filter((x): x is number => x != null))];
  const campIds = [...new Set(logs.map((l) => l.campaignId).filter((x): x is number => x != null))];
  const [stores, camps] = await Promise.all([
    storeIds.length ? prisma.store.findMany({ where: { id: { in: storeIds } }, select: { id: true, name: true, zone: true } }) : [],
    campIds.length ? prisma.campaign.findMany({ where: { id: { in: campIds } }, select: { id: true, name: true } }) : [],
  ]);
  const st = new Map(stores.map((s) => [s.id, s]));
  const cp = new Map(camps.map((c) => [c.id, c.name]));
  return logs.map((l) => {
    const s = l.storeId != null ? st.get(l.storeId) : undefined;
    return {
      id: l.id, at: l.createdAt.toISOString(),
      farmerId: l.farmerId, farmerCode: l.farmer?.code ?? null, farmerName: l.farmerName, mobile: l.mobile,
      store: s ? shortStoreName(s.name) || s.name : null, region: s?.zone ?? null,
      userId: l.userId, callerName: l.callerName, callerCode: l.callerCode,
      source: l.source, sourceLabel: sourceLabel(l.source), campaignId: l.campaignId, campaign: l.campaignId != null ? cp.get(l.campaignId) ?? `#${l.campaignId}` : null,
      actionId: l.actionId, visitId: l.visitId,
      status: l.status, statusLabel: statusLabel(l.status), error: l.error,
      remarks: l.remarks, followUp: l.followUp, followUpLabel: l.followUp && l.followUp !== "NONE" ? followUpLabel(l.followUp) : "",
      followUpDate: l.followUpDate ? l.followUpDate.toISOString().slice(0, 10) : null, followUpActionId: l.followUpActionId, remarksBy: l.remarksBy,
    };
  });
}

export interface CallLogPage {
  rows: CallLogRow[]; total: number;
  kpis: { calls: number; farmers: number; callers: number; placed: number; dialer: number; failed: number; withRemarks: number; followUps: number };
}

/** Admin list (newest first), 100 a page, with KPIs over the whole filter. */
export async function listCallLogs(f: CallLogFilters = {}, page = 0): Promise<CallLogPage | null> {
  if (!(await isCallAdmin())) return null;
  const where = whereOf(f);
  const [logs, total, all] = await Promise.all([
    prisma.callLog.findMany({ where, orderBy: { id: "desc" }, skip: Math.max(0, page) * 100, take: 100, include: { farmer: { select: { code: true } } } }),
    prisma.callLog.count({ where }),
    prisma.callLog.findMany({ where, select: { farmerId: true, mobile: true, userId: true, status: true, remarks: true, followUp: true } }),
  ]);
  const k = { calls: all.length, farmers: new Set(all.map((a) => a.farmerId ?? a.mobile)).size, callers: new Set(all.map((a) => a.userId)).size, placed: 0, dialer: 0, failed: 0, withRemarks: 0, followUps: 0 };
  for (const a of all) {
    if (a.status === "ACCEPTED") k.placed++; else if (a.status === "DIALER") k.dialer++; else if (a.status === "FAILED") k.failed++;
    if (a.remarks || (a.followUp && a.followUp !== "NONE")) k.withRemarks++;
    if (a.followUp && a.followUp !== "NONE") k.followUps++;
  }
  return { rows: await toRows(logs), total, kpis: k };
}

export interface CallerSummary {
  userId: number | null; name: string; code: string | null;
  calls: number; farmers: number; placed: number; dialer: number; failed: number; withRemarks: number; followUps: number;
  bySource: Record<string, number>; last: string;
}

/** Officer-wise calling summary over the same filters. */
export async function getCallerSummary(f: CallLogFilters = {}): Promise<CallerSummary[] | null> {
  if (!(await isCallAdmin())) return null;
  const all = await prisma.callLog.findMany({ where: whereOf({ ...f, userId: null }), select: { userId: true, callerName: true, callerCode: true, farmerId: true, mobile: true, status: true, remarks: true, followUp: true, source: true, createdAt: true } });
  const m = new Map<string, CallerSummary & { fs: Set<string | number> }>();
  for (const a of all) {
    const key = a.userId != null ? `u${a.userId}` : `n${a.callerName ?? ""}`;
    const g = m.get(key) ?? m.set(key, { userId: a.userId, name: a.callerName ?? "Unknown", code: a.callerCode, calls: 0, farmers: 0, placed: 0, dialer: 0, failed: 0, withRemarks: 0, followUps: 0, bySource: {}, last: a.createdAt.toISOString(), fs: new Set() }).get(key)!;
    g.calls++; g.fs.add(a.farmerId ?? a.mobile);
    if (a.status === "ACCEPTED") g.placed++; else if (a.status === "DIALER") g.dialer++; else if (a.status === "FAILED") g.failed++;
    if (a.remarks || (a.followUp && a.followUp !== "NONE")) g.withRemarks++;
    if (a.followUp && a.followUp !== "NONE") g.followUps++;
    g.bySource[a.source] = (g.bySource[a.source] ?? 0) + 1;
    if (a.createdAt.toISOString() > g.last) g.last = a.createdAt.toISOString();
  }
  return [...m.values()].map(({ fs, ...g }) => ({ ...g, farmers: fs.size })).sort((a, b) => b.calls - a.calls || a.name.localeCompare(b.name));
}

export interface CallLogOptions {
  callers: { id: number; name: string; count: number }[];
  stores: { id: number; name: string; count: number }[];
  campaigns: { id: number; name: string; count: number }[];
  firstDate: string | null;
}

/** Filter dropdown options — only values that occur in the log. */
export async function getCallLogOptions(): Promise<CallLogOptions | null> {
  if (!(await isCallAdmin())) return null;
  const [byUser, byStore, byCamp, first] = await Promise.all([
    prisma.callLog.groupBy({ by: ["userId", "callerName", "callerCode"], _count: { _all: true }, where: { userId: { not: null } } }),
    prisma.callLog.groupBy({ by: ["storeId"], _count: { _all: true }, where: { storeId: { not: null } } }),
    prisma.callLog.groupBy({ by: ["campaignId"], _count: { _all: true }, where: { campaignId: { not: null } } }),
    prisma.callLog.findFirst({ orderBy: { id: "asc" }, select: { createdAt: true } }),
  ]);
  const users = new Map<number, { id: number; name: string; count: number }>();
  for (const u of byUser) {
    const e = users.get(u.userId!) ?? users.set(u.userId!, { id: u.userId!, name: `${u.callerName ?? "Unknown"}${u.callerCode ? ` (${u.callerCode})` : ""}`, count: 0 }).get(u.userId!)!;
    e.count += u._count._all;
  }
  const [stores, camps] = await Promise.all([
    prisma.store.findMany({ where: { id: { in: byStore.map((s) => s.storeId!) } }, select: { id: true, name: true } }),
    prisma.campaign.findMany({ where: { id: { in: byCamp.map((c) => c.campaignId!) } }, select: { id: true, name: true } }),
  ]);
  const sn = new Map(stores.map((s) => [s.id, shortStoreName(s.name) || s.name]));
  const cn = new Map(camps.map((c) => [c.id, c.name]));
  return {
    callers: [...users.values()].sort((a, b) => a.name.localeCompare(b.name)),
    stores: byStore.map((s) => ({ id: s.storeId!, name: sn.get(s.storeId!) ?? `#${s.storeId}`, count: s._count._all })).sort((a, b) => a.name.localeCompare(b.name)),
    campaigns: byCamp.map((c) => ({ id: c.campaignId!, name: `#${c.campaignId} ${cn.get(c.campaignId!) ?? ""}`.trim(), count: c._count._all })).sort((a, b) => b.id - a.id),
    firstDate: first ? new Date(first.createdAt.getTime() + IST_MS).toISOString().slice(0, 10) : null,
  };
}

/** One farmer's call history (Farmer 360) — same scoping as the farmer page. */
export async function getFarmerCallHistory(farmerId: number): Promise<{ rows: CallLogRow[]; me: number | null; admin: boolean } | null> {
  if (!Number.isInteger(farmerId)) return null;
  const session = await getSession();
  if (!session) return null;
  const sw = farmerScopeWhere(await getScope());
  if (sw === "none") return null;
  const ok = await prisma.farmer.findFirst({ where: { AND: [{ id: farmerId }, sw ?? {}] }, select: { id: true } });
  if (!ok) return null;
  const logs = await prisma.callLog.findMany({ where: { farmerId }, orderBy: { id: "desc" }, take: 300, include: { farmer: { select: { code: true } } } });
  return { rows: await toRows(logs), me: session.userId, admin: session.roleKey === "sysadmin" || session.roleKey === "central" };
}

/** Excel of the filtered log (up to 50,000 calls) + the officer summary. */
export async function exportCallLogsXlsx(f: CallLogFilters = {}): Promise<{ ok: boolean; filename?: string; b64?: string; error?: string }> {
  if (!(await isCallAdmin())) return { ok: false, error: "Only admins can download call logs." };
  const logs = await prisma.callLog.findMany({ where: whereOf(f), orderBy: { id: "desc" }, take: 50_000, include: { farmer: { select: { code: true } } } });
  if (!logs.length) return { ok: false, error: "No calls match these filters." };
  const rows = await toRows(logs);
  const summary = (await getCallerSummary(f)) ?? [];
  const ist = (iso: string) => new Date(new Date(iso).getTime() + IST_MS).toISOString().slice(0, 16).replace("T", " ");
  const calls = [
    ["Call date & time (IST)", "Farmer code", "Farmer name", "Mobile", "Store", "Region", "Calling officer", "Employee code", "Source section", "Campaign",
      "Call status", "Remarks", "Follow-up", "Follow-up date", "Action Registry task", "Notes added by"],
    ...rows.map((r) => [ist(r.at), r.farmerCode ?? "", r.farmerName ?? "", r.mobile, r.store ?? "", r.region ?? "", r.callerName ?? "", r.callerCode ?? "", r.sourceLabel, r.campaign ?? "",
      r.statusLabel + (r.error ? ` — ${r.error}` : ""), r.remarks ?? "", r.followUpLabel, r.followUpDate ?? "", r.followUpActionId ? `#${r.followUpActionId}` : "", r.remarksBy ?? ""]),
  ];
  const officers = [
    ["Calling officer", "Employee code", "Calls", "Farmers called", "Placed (click-to-call)", "Phone dialer", "Failed", "Calls with notes", "Follow-ups set",
      ...CALL_SOURCES.map((s) => `From ${sourceLabel(s)}`), "Last call (IST)"],
    ...summary.map((s) => [s.name, s.code ?? "", s.calls, s.farmers, s.placed, s.dialer, s.failed, s.withRemarks, s.followUps, ...CALL_SOURCES.map((k) => s.bySource[k] ?? 0), ist(s.last)]),
  ];
  const b64 = await buildStyledWorkbookB64([
    { name: "Calls", rows: calls, wrapCols: [11], wrapHeaders: true },
    { name: "By officer", rows: officers, numFmt: Object.fromEntries(Array.from({ length: 13 }, (_, i) => [i + 2, "#,##0"])), wrapHeaders: true },
  ]);
  const stamp = f.from || f.to ? `${f.from ?? "start"}_to_${f.to ?? "today"}` : "all_time";
  return { ok: true, filename: `Field360_call_logs_${stamp}.xlsx`, b64 };
}
