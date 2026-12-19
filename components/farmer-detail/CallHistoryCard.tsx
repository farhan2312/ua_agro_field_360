"use client";

import { useCallback, useEffect, useState } from "react";
import { getFarmerCallHistory, type CallLogRow } from "@/app/actions/call-logs";
import { CallRemarksForm } from "@/components/CallNotes";
import { CALL_SOURCE_COLOR, type CallSource } from "@/lib/call-sources";

const CARD = "rounded-[14px] border border-black/[0.03] bg-white p-[22px] shadow-[0_1px_3px_rgba(0,0,0,0.04)]";
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const day = (ymd: string) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-IN", { timeZone: "UTC", day: "numeric", month: "short" });

/** Every call to this farmer from Field360 — who called, when, from which page, and the call notes. */
export function CallHistoryCard({ farmerId }: { farmerId: number }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof getFarmerCallHistory>> | undefined>(undefined);
  const [editing, setEditing] = useState<number | null>(null);

  const load = useCallback(() => { getFarmerCallHistory(farmerId).then(setData).catch(() => setData(null)); }, [farmerId]);
  useEffect(load, [load]);

  const rows = data?.rows ?? [];
  const canEdit = (r: CallLogRow) => !!data && (data.admin || r.userId === data.me);

  return (
    <div className={CARD}>
      <div className="mb-1 flex items-center gap-2">
        <span className="text-[15px] font-bold text-[#1A1C1A]">📞 Call history</span>
        {rows.length > 0 && <span className="rounded-full bg-[#E3F2FD] px-2 py-0.5 text-[11px] font-bold text-[#1565C0]">{rows.length}</span>}
        <button type="button" onClick={load} className="ml-auto text-[11px] font-semibold text-[#757575] hover:text-[#1A1C1A]" title="Refresh">↻ Refresh</button>
      </div>
      <div className="mb-4 text-[12px] text-[#9E9E9E]">Every call made to this farmer from Field360 — from campaigns, this profile, visits or the Action Registry — with the officer&apos;s notes.</div>

      {data === undefined ? <div className="py-6 text-center text-[12.5px] text-[#9E9E9E]">Loading…</div> : rows.length === 0 ? (
        <div className="rounded-[10px] bg-[#FAFBFA] px-3 py-6 text-center text-[12.5px] text-[#9E9E9E]">No calls logged yet. Tap the farmer&apos;s number to call.</div>
      ) : (
        <div className="flex max-h-[460px] flex-col gap-2 overflow-auto pr-1">
          {rows.map((r) => {
            const c = CALL_SOURCE_COLOR[r.source as CallSource] ?? "#9E9E9E";
            const hasNotes = !!(r.remarks || r.followUpLabel);
            return (
              <div key={r.id} className="rounded-[10px] border border-[#F0F0F0] px-3 py-2.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px]">
                  <span className="font-semibold tabular-nums text-[#1A1C1A]">{when(r.at)}</span>
                  <span className="rounded-full px-2 py-0.5 text-[10.5px] font-bold" style={{ background: `${c}14`, color: c }}>{r.sourceLabel}</span>
                  {r.campaign && <span className="max-w-[200px] truncate text-[11px] text-[#757575]" title={r.campaign}>{r.campaign}</span>}
                  <span className="text-[11.5px] text-[#616161]">by <b className="text-[#1A1C1A]">{r.callerName ?? "—"}</b>{r.callerCode ? ` (${r.callerCode})` : ""}</span>
                  <span className={`text-[10.5px] font-semibold ${r.status === "FAILED" ? "text-[#C62828]" : "text-[#9E9E9E]"}`}>{r.statusLabel}</span>
                  {canEdit(r) && editing !== r.id && (
                    <button type="button" onClick={() => setEditing(r.id)} className="ml-auto rounded-md bg-[#F3E5F5] px-2 py-0.5 text-[11px] font-semibold text-[#6A1B9A] hover:bg-[#E9D5F0]">{hasNotes ? "✎ Edit notes" : "+ Add notes"}</button>
                  )}
                </div>
                {editing === r.id ? (
                  <div className="mt-2">
                    <CallRemarksForm callId={r.id} initial={{ remarks: r.remarks, followUp: r.followUp, followUpDate: r.followUpDate }}
                      onCancel={() => setEditing(null)} onDone={() => { setEditing(null); load(); }} />
                  </div>
                ) : hasNotes ? (
                  <div className="mt-1 text-[12.5px] text-[#424242]">
                    {r.remarks && <div className="whitespace-pre-wrap">{r.remarks}</div>}
                    {r.followUpLabel && <div className="mt-0.5 text-[11.5px] font-semibold text-[#00838F]">→ {r.followUpLabel}{r.followUpDate ? ` · ${day(r.followUpDate)}` : ""}{r.followUpActionId ? " · in Action Registry" : ""}</div>}
                  </div>
                ) : (
                  <div className="mt-1 text-[11.5px] text-[#BDBDBD]">No notes</div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
