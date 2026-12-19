"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  listCallLogs, getCallerSummary, exportCallLogsXlsx,
  type CallLogFilters, type CallLogOptions, type CallLogPage, type CallLogRow, type CallerSummary,
} from "@/app/actions/call-logs";
import { VisitDateFilter } from "@/components/analytics/VisitDateFilter";
import { CallRemarksForm } from "@/components/CallNotes";
import { Modal, ModalHeader } from "@/components/interactive";
import { downloadB64 } from "@/lib/download";
import { CALL_SOURCES, CALL_SOURCE_COLOR, CALL_SOURCE_LABEL, sourceLabel, type CallSource } from "@/lib/call-sources";

const CARD = "rounded-[14px] border border-black/[0.04] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)]";
const SELECT = "rounded-[8px] border border-[#E0E0E0] bg-white px-2.5 py-1.5 text-[12px] text-[#1A1C1A] outline-none focus:border-[#2E7D32]";
const n = (x: number) => x.toLocaleString("en-IN");
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const day = (ymd: string) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-IN", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
const STATUS_STYLE: Record<string, { bg: string; c: string }> = { ACCEPTED: { bg: "#E8F5E9", c: "#2E7D32" }, DIALER: { bg: "#FFF8E1", c: "#8D6E00" }, FAILED: { bg: "#FDECEA", c: "#C62828" } };

function SourceChip({ s }: { s: string }) {
  const c = CALL_SOURCE_COLOR[s as CallSource] ?? "#9E9E9E";
  return <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10.5px] font-bold" style={{ background: `${c}14`, color: c }}><span className="h-1.5 w-1.5 rounded-full" style={{ background: c }} />{sourceLabel(s)}</span>;
}

/** Admin Call Logs: every call to a farmer — who called, when, from which page, outcome notes. */
export function CallLogsScreen({ options }: { options: CallLogOptions }) {
  const [tab, setTab] = useState<"calls" | "officers">("calls");
  const [f, setF] = useState<CallLogFilters>({});
  const [q, setQ] = useState("");
  const [page, setPage] = useState<CallLogPage | null>(null);
  const [more, setMore] = useState<CallLogRow[]>([]);
  const [pageNo, setPageNo] = useState(0);
  const [officers, setOfficers] = useState<CallerSummary[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<CallLogRow | null>(null);
  const [exporting, setExporting] = useState(false);
  const seq = useRef(0);

  // Debounce the search box into the filters.
  useEffect(() => { const t = setTimeout(() => setF((p) => (p.q === q ? p : { ...p, q })), 350); return () => clearTimeout(t); }, [q]);

  const reload = () => {
    const s = ++seq.current;
    setLoading(true);
    Promise.all([listCallLogs(f, 0), getCallerSummary(f)])
      .then(([p, o]) => { if (s === seq.current) { setPage(p); setMore([]); setPageNo(0); setOfficers(o); setLoading(false); } })
      .catch(() => { if (s === seq.current) setLoading(false); });
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(reload, [f]);

  const rows = useMemo(() => [...(page?.rows ?? []), ...more], [page, more]);
  const loadMore = async () => {
    const next = pageNo + 1;
    const p = await listCallLogs(f, next);
    if (p) { setMore((m) => [...m, ...p.rows]); setPageNo(next); }
  };
  const set = <K extends keyof CallLogFilters>(k: K, v: CallLogFilters[K]) => setF((p) => ({ ...p, [k]: v }));
  const active = !!(f.from || f.to || f.source || f.status || f.userId || f.storeId || f.campaignId || f.remarks || f.q);

  const doExport = async () => {
    setExporting(true);
    try { const r = await exportCallLogsXlsx(f); if (r.ok && r.b64 && r.filename) downloadB64(r.b64, r.filename); else alert(r.error ?? "Export failed."); }
    finally { setExporting(false); }
  };

  const k = page?.kpis;
  return (
    <div className="flex flex-col gap-[14px]">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-[10px] border border-[#E0E0E0] bg-[#F5F7F5] p-0.5">
          {([["calls", "📞 All calls"], ["officers", "👤 By officer"]] as const).map(([key, label]) => (
            <button key={key} type="button" onClick={() => setTab(key)}
              className={`rounded-[8px] px-3.5 py-1.5 text-[12.5px] font-semibold ${tab === key ? "bg-white text-[#1A1C1A] shadow-sm" : "text-[#757575]"}`}>{label}</button>
          ))}
        </div>
        <button type="button" onClick={doExport} disabled={exporting || !k?.calls}
          className="ml-auto rounded-[8px] border border-[#2E7D32] px-3 py-1.5 text-[12px] font-semibold text-[#2E7D32] hover:bg-[#F1F8F1] disabled:opacity-40">
          {exporting ? "Preparing…" : "⬇ Excel"}
        </button>
      </div>

      {/* Filters */}
      <div>
        <VisitDateFilter label="Call dates:" minDate={options.firstDate} from={f.from} to={f.to} onChange={(from, to) => setF((p) => ({ ...p, from, to }))} />
        <div className={`${CARD} flex flex-wrap items-center gap-2 p-3`}>
          <select className={SELECT} value={f.source ?? ""} onChange={(e) => set("source", e.target.value || undefined)} aria-label="Source section">
            <option value="">All sections</option>
            {CALL_SOURCES.map((s) => <option key={s} value={s}>{CALL_SOURCE_LABEL[s]}</option>)}
          </select>
          <select className={SELECT} value={f.userId ?? ""} onChange={(e) => set("userId", e.target.value ? Number(e.target.value) : null)} aria-label="Calling officer">
            <option value="">All officers</option>
            {options.callers.map((c) => <option key={c.id} value={c.id}>{c.name} · {n(c.count)}</option>)}
          </select>
          <select className={SELECT} value={f.storeId ?? ""} onChange={(e) => set("storeId", e.target.value ? Number(e.target.value) : null)} aria-label="Farmer's store">
            <option value="">All stores</option>
            {options.stores.map((s) => <option key={s.id} value={s.id}>{s.name} · {n(s.count)}</option>)}
          </select>
          {options.campaigns.length > 0 && (
            <select className={SELECT} value={f.campaignId ?? ""} onChange={(e) => set("campaignId", e.target.value ? Number(e.target.value) : null)} aria-label="Campaign">
              <option value="">All campaigns</option>
              {options.campaigns.map((c) => <option key={c.id} value={c.id}>{c.name} · {n(c.count)}</option>)}
            </select>
          )}
          <select className={SELECT} value={f.status ?? ""} onChange={(e) => set("status", e.target.value || undefined)} aria-label="Call status">
            <option value="">Any status</option>
            <option value="ACCEPTED">Placed (click-to-call)</option>
            <option value="DIALER">Phone dialer</option>
            <option value="FAILED">Failed</option>
          </select>
          <select className={SELECT} value={f.remarks ?? ""} onChange={(e) => set("remarks", (e.target.value || null) as CallLogFilters["remarks"])} aria-label="Notes">
            <option value="">With or without notes</option>
            <option value="with">With notes</option>
            <option value="without">No notes yet</option>
          </select>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search farmer name, code or mobile…"
            className="w-full rounded-[8px] border border-[#E0E0E0] px-2.5 py-1.5 text-[12px] sm:ml-auto sm:w-[240px]" />
          {active && <button type="button" onClick={() => { setF({}); setQ(""); }} className="text-[11.5px] font-semibold text-[#C62828]">× Clear filters</button>}
        </div>
      </div>

      {/* KPIs */}
      {k && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {([["Calls", n(k.calls), "#1A1C1A"], ["Farmers called", n(k.farmers), "#1565C0"], ["Officers calling", n(k.callers), "#1A1C1A"],
            ["Placed via click-to-call", n(k.placed), "#2E7D32"], ["Phone dialer", n(k.dialer), "#8D6E00"], ["Calls with notes", `${n(k.withRemarks)}${k.calls ? ` · ${Math.round((k.withRemarks / k.calls) * 100)}%` : ""}`, "#6A1B9A"], ["Follow-ups set", n(k.followUps), "#00838F"]] as const).map(([l, v, c]) => (
            <div key={l} className={`${CARD} px-3 py-2.5`}>
              <div className="text-[10px] font-bold uppercase tracking-[0.3px] text-[#9E9E9E]">{l}</div>
              <div className="text-[18px] font-bold tabular-nums" style={{ color: c }}>{v}</div>
            </div>
          ))}
        </div>
      )}

      <div className={`${CARD} ${loading ? "opacity-60 transition-opacity" : ""}`}>
        {!page ? <div className="py-10 text-center text-[12.5px] text-[#9E9E9E]">Loading…</div> : tab === "calls" ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1100px] text-left text-[12px]">
                <thead className="bg-[#F7F8F7] text-[10.5px] uppercase tracking-[0.3px] text-[#757575]">
                  <tr>
                    <th className="px-3 py-2.5">Date &amp; time</th><th className="px-3 py-2.5">Farmer</th><th className="px-3 py-2.5">Mobile</th><th className="px-3 py-2.5">Store · Region</th>
                    <th className="px-3 py-2.5">Calling officer</th><th className="px-3 py-2.5">Source</th><th className="px-3 py-2.5">Status</th><th className="px-3 py-2.5">Remarks · Follow-up</th><th className="px-3 py-2.5" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const ss = STATUS_STYLE[r.status] ?? { bg: "#F5F5F5", c: "#616161" };
                    return (
                      <tr key={r.id} className="border-t border-[#F3F3F3] align-top">
                        <td className="whitespace-nowrap px-3 py-2 tabular-nums text-[#424242]">{when(r.at)}</td>
                        <td className="px-3 py-2">
                          {r.farmerId ? <Link href={`/farmers/${r.farmerId}`} className="font-semibold text-[#1A1C1A] hover:underline">{r.farmerName ?? "Farmer"}</Link> : <span className="text-[#9E9E9E]">Not linked</span>}
                          {r.farmerCode && <div className="text-[10.5px] text-[#9E9E9E]">{r.farmerCode}</div>}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 tabular-nums">{r.mobile}</td>
                        <td className="px-3 py-2 text-[#424242]">{r.store ?? "—"}<div className="text-[10.5px] text-[#9E9E9E]">{r.region ?? ""}</div></td>
                        <td className="px-3 py-2"><span className="font-semibold text-[#1A1C1A]">{r.callerName ?? "—"}</span>{r.callerCode && <div className="text-[10.5px] text-[#9E9E9E]">{r.callerCode}</div>}</td>
                        <td className="px-3 py-2">
                          <SourceChip s={r.source} />
                          {r.campaign && <div className="mt-0.5 max-w-[180px] truncate text-[10.5px] text-[#757575]" title={r.campaign}>{r.campaign}</div>}
                          {r.visitId && <Link href={`/visits/${r.visitId}`} className="mt-0.5 block text-[10.5px] text-[#2E7D32] hover:underline">Visit ↗</Link>}
                          {r.actionId && <div className="mt-0.5 text-[10.5px] text-[#757575]">Task #{r.actionId}</div>}
                        </td>
                        <td className="px-3 py-2"><span className="whitespace-nowrap rounded-full px-2 py-0.5 text-[10.5px] font-bold" style={{ background: ss.bg, color: ss.c }} title={r.error ?? undefined}>{r.statusLabel}</span></td>
                        <td className="max-w-[320px] px-3 py-2 text-[#424242]">
                          {r.remarks ? <div className="whitespace-pre-wrap">{r.remarks}</div> : !r.followUpLabel && <span className="text-[#BDBDBD]">No notes</span>}
                          {r.followUpLabel && <div className="mt-0.5 text-[11px] font-semibold text-[#00838F]">→ {r.followUpLabel}{r.followUpDate ? ` · ${day(r.followUpDate)}` : ""}{r.followUpActionId ? ` · task #${r.followUpActionId}` : ""}</div>}
                          {r.remarksBy && r.remarksBy !== r.callerName && <div className="text-[10.5px] text-[#9E9E9E]">notes by {r.remarksBy}</div>}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button type="button" onClick={() => setEditing(r)} className="rounded-md bg-[#F3E5F5] px-2 py-1 text-[11px] font-semibold text-[#6A1B9A] hover:bg-[#E9D5F0]">✎ Notes</button>
                        </td>
                      </tr>
                    );
                  })}
                  {rows.length === 0 && <tr><td colSpan={9} className="px-3 py-10 text-center text-[#9E9E9E]">No calls {active ? "match these filters" : "logged yet"}.</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="flex items-center gap-3 border-t border-[#F3F3F3] px-4 py-2.5 text-[11.5px] text-[#757575]">
              Showing {n(rows.length)} of {n(page.total)}
              {rows.length < page.total && <button type="button" onClick={loadMore} className="rounded-[8px] border border-[#E0E0E0] px-3 py-1 font-semibold text-[#1A1C1A] hover:bg-[#F5F7F5]">Load 100 more</button>}
            </div>
          </>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-[12px]">
              <thead className="bg-[#F7F8F7] text-[10.5px] uppercase tracking-[0.3px] text-[#757575]">
                <tr>
                  <th className="px-3 py-2.5">Officer</th><th className="px-3 py-2.5 text-right">Calls</th><th className="px-3 py-2.5 text-right">Farmers</th>
                  <th className="px-3 py-2.5 text-right">Click-to-call</th><th className="px-3 py-2.5 text-right">Dialer</th><th className="px-3 py-2.5 text-right">Failed</th>
                  <th className="px-3 py-2.5 text-right">With notes</th><th className="px-3 py-2.5 text-right">Follow-ups</th><th className="px-3 py-2.5">From</th><th className="px-3 py-2.5">Last call</th>
                </tr>
              </thead>
              <tbody>
                {(officers ?? []).map((o) => (
                  <tr key={`${o.userId}-${o.name}`} onClick={() => { if (o.userId != null) { set("userId", o.userId); setTab("calls"); } }}
                    className="cursor-pointer border-t border-[#F3F3F3] hover:bg-[#FAFBFA]" title="See this officer's calls">
                    <td className="px-3 py-2"><span className="font-semibold text-[#1A1C1A]">{o.name}</span>{o.code && <span className="ml-1.5 text-[10.5px] text-[#9E9E9E]">{o.code}</span>}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{n(o.calls)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{n(o.farmers)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{o.placed ? n(o.placed) : "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{o.dialer ? n(o.dialer) : "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{o.failed ? n(o.failed) : "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{n(o.withRemarks)} <span className="text-[10.5px] text-[#9E9E9E]">{Math.round((o.withRemarks / o.calls) * 100)}%</span></td>
                    <td className="px-3 py-2 text-right tabular-nums">{o.followUps ? n(o.followUps) : "—"}</td>
                    <td className="px-3 py-2"><div className="flex flex-wrap gap-1">{Object.entries(o.bySource).sort((a, b) => b[1] - a[1]).map(([s, c]) => <span key={s} className="text-[10.5px] text-[#616161]"><SourceChip s={s} /> {n(c)}</span>)}</div></td>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums text-[#424242]">{when(o.last)}</td>
                  </tr>
                ))}
                {(officers ?? []).length === 0 && <tr><td colSpan={10} className="px-3 py-10 text-center text-[#9E9E9E]">No calls {active ? "match these filters" : "logged yet"}.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal open={editing != null} onClose={() => setEditing(null)} className="max-w-[520px]">
        {editing && (<>
          <ModalHeader eyebrow="Call notes" eyebrowColor="#6A1B9A" title={`${editing.farmerName ?? editing.mobile} · ${when(editing.at)}`} onClose={() => setEditing(null)} />
          <div className="px-5 pb-5 pt-2">
            <div className="mb-2 text-[12px] text-[#757575]">Called by {editing.callerName ?? "—"}{editing.callerCode ? ` (${editing.callerCode})` : ""} from {editing.sourceLabel}.</div>
            <CallRemarksForm callId={editing.id} initial={{ remarks: editing.remarks, followUp: editing.followUp, followUpDate: editing.followUpDate }}
              onCancel={() => setEditing(null)} onDone={() => { setEditing(null); reload(); }} />
          </div>
        </>)}
      </Modal>
    </div>
  );
}
