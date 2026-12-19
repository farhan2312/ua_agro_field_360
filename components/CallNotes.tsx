"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { saveCallRemarks } from "@/app/actions/click-call";
import { FOLLOW_UPS, FOLLOW_UP_LABEL, type FollowUp } from "@/lib/call-sources";

/* ── Tiny global store: CallLink pushes here, the host (mounted once in the app layout) renders it, so the
      notes popup survives the calling row/card unmounting (e.g. the campaign focus card moving on). ── */

export interface CallNotice { ok: boolean; text: string; callId?: number; farmerName?: string | null; mobile?: string }
let current: CallNotice | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
export function showCallNotice(n: CallNotice | null) { current = n; emit(); }
const subscribe = (f: () => void) => { subs.add(f); return () => subs.delete(f); };

const todayIst = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const plusDays = (d: number) => new Date(Date.now() + 330 * 60000 + d * 864e5).toISOString().slice(0, 10);

/** Remarks + follow-up form for one call — used by the popup and by "Add remarks" in a call history. */
export function CallRemarksForm({ callId, initial, onDone, onCancel, compact }: {
  callId: number;
  initial?: { remarks?: string | null; followUp?: string | null; followUpDate?: string | null };
  onDone?: (r: { remarks: string; followUp: FollowUp; followUpDate: string | null; actionCreated?: boolean }) => void;
  onCancel?: () => void;
  compact?: boolean;
}) {
  const [remarks, setRemarks] = useState(initial?.remarks ?? "");
  const [followUp, setFollowUp] = useState<FollowUp>((initial?.followUp as FollowUp) || "NONE");
  const [date, setDate] = useState(initial?.followUpDate ?? "");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const save = async () => {
    setSaving(true); setErr(null);
    try {
      const r = await saveCallRemarks(callId, { remarks, followUp, followUpDate: followUp === "NONE" ? null : date || null });
      if (!r.ok) setErr(r.error ?? "Couldn't save.");
      else onDone?.({ remarks: remarks.trim(), followUp, followUpDate: followUp === "NONE" ? null : date || null, actionCreated: r.actionCreated });
    } catch { setErr("Couldn't save — check your connection."); }
    finally { setSaving(false); }
  };

  return (
    <div className="flex flex-col gap-2">
      <textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} rows={compact ? 2 : 3} maxLength={2000}
        placeholder="What happened on the call? (e.g. interested in DAP, call after harvest)"
        className="w-full resize-y rounded-[8px] border border-[#E0E0E0] px-2.5 py-2 text-[13px] text-[#1A1C1A] outline-none focus:border-[#2E7D32]" />
      <div className="flex flex-wrap gap-1.5">
        {FOLLOW_UPS.map((f) => (
          <button key={f} type="button" onClick={() => { setFollowUp(f); if (f !== "NONE" && !date) setDate(plusDays(f === "CALL_AGAIN" ? 2 : 7)); }}
            className={`rounded-full border px-2.5 py-1 text-[11.5px] font-semibold ${followUp === f ? "border-[#2E7D32] bg-[#E8F5E9] text-[#1B5E20]" : "border-[#E0E0E0] bg-white text-[#616161]"}`}>
            {FOLLOW_UP_LABEL[f]}
          </button>
        ))}
      </div>
      {followUp !== "NONE" && (
        <label className="flex flex-wrap items-center gap-2 text-[12px] text-[#424242]">
          Follow-up date
          <input type="date" value={date} min={todayIst()} onChange={(e) => setDate(e.target.value)}
            className="rounded-[8px] border border-[#E0E0E0] px-2 py-1 text-[12px]" />
          <span className="text-[11px] text-[#9E9E9E]">{date ? "A task is added to the Action Registry." : "Leave blank for no task."}</span>
        </label>
      )}
      {err && <div className="text-[12px] font-semibold text-[#C62828]">{err}</div>}
      <div className="flex items-center justify-end gap-2">
        {onCancel && <button type="button" onClick={onCancel} className="rounded-[8px] px-3 py-1.5 text-[12.5px] font-semibold text-[#757575] hover:bg-[#F5F5F5]">Later</button>}
        <button type="button" onClick={save} disabled={saving || (!remarks.trim() && followUp === "NONE")}
          className="rounded-[8px] bg-[#2E7D32] px-3.5 py-1.5 text-[12.5px] font-bold text-white hover:bg-[#1B5E20] disabled:opacity-40">
          {saving ? "Saving…" : "Save notes"}
        </button>
      </div>
    </div>
  );
}

/** The floating call status + notes popup. Mount once (app layout). */
export function CallNotesHost() {
  const n = useSyncExternalStore(subscribe, () => current, () => null);
  const [saved, setSaved] = useState<string | null>(null);

  // A plain status message (no call to annotate) clears itself.
  useEffect(() => {
    if (!n || n.callId) return;
    const t = setTimeout(() => showCallNotice(null), n.ok ? 8000 : 10000);
    return () => clearTimeout(t);
  }, [n]);
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(null), 3500);
    return () => clearTimeout(t);
  }, [saved]);

  if (saved) {
    return (
      <div role="status" className="fixed inset-x-0 bottom-5 z-[1000] flex justify-center px-4">
        <div className="rounded-[12px] bg-[#1B5E20] px-4 py-3 text-[13px] font-medium text-white shadow-lg">✓ {saved}</div>
      </div>
    );
  }
  if (!n) return null;
  return (
    <div className="fixed inset-x-0 bottom-3 z-[1000] flex justify-center px-3 sm:inset-x-auto sm:right-5 sm:bottom-5 sm:justify-end" onClick={(e) => e.stopPropagation()}>
      <div className="w-full max-w-[420px] overflow-hidden rounded-[14px] bg-white shadow-[0_8px_30px_rgba(0,0,0,0.22)] ring-1 ring-black/5">
        <div className={`flex items-start gap-2 px-4 py-3 text-[13px] font-medium text-white ${n.ok ? "bg-[#1B5E20]" : "bg-[#B71C1C]"}`}>
          <span>{n.ok ? "📞" : "⚠️"}</span>
          <span className="flex-1">{n.text}</span>
          <button type="button" onClick={() => showCallNotice(null)} className="ml-2 text-white/70 hover:text-white" aria-label="Close">✕</button>
        </div>
        {n.callId && (
          <div className="px-4 py-3">
            <div className="mb-2 text-[12.5px] font-bold text-[#1A1C1A]">
              Call notes{n.farmerName ? ` — ${n.farmerName}` : n.mobile ? ` — ${n.mobile}` : ""}
              <span className="ml-1.5 text-[11px] font-normal text-[#9E9E9E]">add after the call · optional</span>
            </div>
            <CallRemarksForm key={n.callId} callId={n.callId} compact
              onCancel={() => showCallNotice(null)}
              onDone={(r) => { showCallNotice(null); setSaved(r.actionCreated ? "Notes saved · follow-up added to the Action Registry" : "Call notes saved"); }} />
          </div>
        )}
      </div>
    </div>
  );
}
