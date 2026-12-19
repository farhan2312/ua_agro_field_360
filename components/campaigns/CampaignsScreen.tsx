"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Modal, ModalHeader } from "@/components/interactive";
import { segMeta, VALUE_SEGMENTS, LIFECYCLE_SEGMENTS, VALUE_TITLE, LIFECYCLE_TITLE } from "@/lib/campaign-segments";
import { SmsSender } from "./SmsSender";
import { WaSender } from "./WaSender";
import { BroadcastPanel } from "./BroadcastPanel";
import { PrevRoundTag } from "./PrevRoundTag";
import { RoundsTab, RoundStrip, RoundBadge, roundColor } from "./CampaignRoundsPanel";
import { BroadcastHistory } from "./BroadcastHistory";
import { PhasesPanel } from "./phases/PhasesPanel";
import { PhaseOutreachPanel } from "./phases/PhaseOutreachPanel";
import { HelpersModal } from "./HelpersModal";
import { ClusterMultiSelect } from "./ClusterMultiSelect";
import { LocationFilterBar } from "./LocationFilter";
import { EMPTY_LOC, locActive, locMatcher, locLine, type LocFilter } from "@/lib/campaign-location";
import { CallLink } from "@/components/ClickToCall";
import { TeamPicker, type TeamValue } from "./TeamPicker";
import type { TeamOfficer, TeamCampaigner } from "@/lib/campaign-team";
import { WA_VAR_TOKENS, SAMPLE_VARS, fillNamedTemplate, countDltVars, fillDltTemplate } from "@/lib/campaign-vars";
import { listTemplates, type WaTemplate } from "@/app/actions/whatsapp-templates";
import { useConfirm } from "@/components/ConfirmDialog";
import { cropLabel } from "@/lib/crops";
import { inr } from "@/lib/format";
import {
  saveCommTemplate, createCommTemplate, deleteCommTemplate, createCampaign, previewCampaignAudience, getTeamCandidates, getCampaignTeam, setCampaignTeam, getCampaignTracker, extendCampaign, updateCampaignCommPlans, deleteCampaign, getCampaignContactList, markCampaignMember, getCampaignAnalytics, getCampaignRoundAnalytics, exportCampaignAudienceXlsx, exportCampaignTrackerXlsx, getSmsTemplates,
  type CampaignListItem, type CampaignTracker, type ProjectVM, type CampaignMemberVM, type RoundAnalytics, type CampaignAnalytics, type SmsTemplateVM, type TrackerScope, type SegRow, type MatchView, type CallRow,
} from "@/app/actions/campaigns";
import { downloadB64 } from "@/lib/download";

/** Distinct-crop option (kept here as it's imported by the Farmer Clusters + Projects screens). */
export interface CropOption { crop: string; count: number }
/** Distinct Target-pest option (item-code derived). */
export interface PestOption { pest: string; count: number }

export interface CommTemplateVM {
  id: number; name: string; language: string; promoType: string;
  segment: string; segments: string[]; priority: number; medium: string; offer: string; timingLabel: string; template: string;
  dltTemplateId?: string | null;
  waTemplateName?: string | null;
  waLanguage?: string | null;
  waVariables?: string[];
  smsVariables?: string[];
}
export interface StoreLite { id: number; name: string }
/** An approved Meta template + the friendly names of its {{1}},{{2}}… slots (for comm-plan var mapping). */
export interface TemplateVarHint { name: string; language: string; labels: string[] }

const CARD = "rounded-[14px] border border-black/[0.04] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)]";
const n = (x: number) => x.toLocaleString("en-IN");

/* ══════════════════ Comm plan (WF3) ══════════════════ */

const LANG_LABEL: Record<string, string> = { en: "English", hi: "हिंदी" };
const MEDIUM_CHIPS = ["All", "WhatsApp", "Call", "SMS"];
const PROMO_TYPES = ["General", "Discount", "Festival", "New launch", "Scheme/Credit", "Reminder"];

const MEDIA = ["WhatsApp", "SMS", "Call"];
// Insertable named slots for SMS/Call — every farmer field we can fill at send time (from WA_VAR_TOKENS,
// minus the niche "₹ to reach HNI" gap). Each is { slot: "[name]", label: "Farmer first name" }.
const NAMED_SLOTS = WA_VAR_TOKENS.filter((t) => t.key !== "gap");

/** Fill a template with sample values for a live preview (WhatsApp → {{n}} via mapping; else named slots). */
function samplePreview(t: { medium: string; template?: string | null; waVariables?: string[] }): string {
  const body = t.template ?? "";
  if ((t.medium || "") === "WhatsApp")
    return body.replace(/\{\{\s*(\d+)\s*\}\}/g, (_, n) => SAMPLE_VARS[(t.waVariables ?? [])[Number(n) - 1] ?? ""] ?? `{{${n}}}`);
  return fillNamedTemplate(body, SAMPLE_VARS);
}

/** Full editable form for one comm plan (used by both edit + create). Fields adapt to the chosen medium. */
function CommPlanForm({ draft, setDraft }: { draft: CommTemplateVM; setDraft: (t: CommTemplateVM) => void }) {
  const input = "rounded-lg border border-[#E0E0E0] px-3 py-2 text-[13px]";
  const med = draft.medium || "WhatsApp";
  const isWa = med === "WhatsApp", isSms = med === "SMS", isCall = med === "Call";
  const body = draft.template ?? "";
  const taRef = useRef<HTMLTextAreaElement>(null);
  // Insert at the cursor (falls back to the end), then restore the caret after the inserted text.
  const insertSlot = (s: string) => {
    const ta = taRef.current;
    const at = ta ? ta.selectionStart : body.length;
    const end = ta ? ta.selectionEnd : body.length;
    const next = body.slice(0, at) + s + body.slice(end);
    setDraft({ ...draft, template: next });
    requestAnimationFrame(() => { if (ta) { ta.focus(); const p = at + s.length; ta.setSelectionRange(p, p); } });
  };
  const preview = samplePreview(draft);
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div><label className="text-[10px] font-bold uppercase text-[#9E9E9E]">Name</label>
          <input className={`${input} w-full`} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. Festival Bonanza — English" /></div>
        <div className="grid grid-cols-2 gap-2">
          <div><label className="text-[10px] font-bold uppercase text-[#9E9E9E]">Language</label>
            <select className={`${input} w-full bg-white`} value={draft.language} onChange={(e) => setDraft({ ...draft, language: e.target.value })}>
              <option value="hi">हिंदी</option><option value="en">English</option>
            </select></div>
          <div><label className="text-[10px] font-bold uppercase text-[#9E9E9E]">Promotion</label>
            <select className={`${input} w-full bg-white`} value={draft.promoType} onChange={(e) => setDraft({ ...draft, promoType: e.target.value })}>
              {PROMO_TYPES.map((p) => <option key={p} value={p}>{p}</option>)}
            </select></div>
        </div>
      </div>
      {/* Target segments — multi-select. Empty = All. Value tiers + lifecycle (incl. Leads). */}
      <div>
        <label className="text-[10px] font-bold uppercase text-[#9E9E9E]">Target segments <span className="normal-case text-[#BDBDBD]">(none selected = All)</span></label>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={() => setDraft({ ...draft, segments: [] })}
            className="rounded-full border px-3 py-1 text-[11.5px] font-semibold"
            style={{ background: draft.segments.length === 0 ? "#E8F5E9" : "#fff", color: draft.segments.length === 0 ? "#2E7D32" : "#616161", borderColor: draft.segments.length === 0 ? "#2E7D32" : "#E0E0E0" }}>All</button>
          <span className="mx-0.5 h-4 w-px bg-[#EEE]" />
          {[...VALUE_SEGMENTS, ...LIFECYCLE_SEGMENTS].map((s) => {
            const on = draft.segments.includes(s); const m = segMeta(s);
            return (
              <button key={s} type="button"
                onClick={() => setDraft({ ...draft, segments: on ? draft.segments.filter((x) => x !== s) : [...draft.segments, s] })}
                className="rounded-full border px-3 py-1 text-[11.5px] font-semibold"
                style={{ background: on ? m.bg : "#fff", color: on ? m.color : "#9E9E9E", borderColor: on ? m.color : "#E0E0E0" }}>{m.label}</button>
            );
          })}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div><label className="text-[10px] font-bold uppercase text-[#9E9E9E]">Medium</label>
          <select className={`${input} w-full bg-white`} value={med} onChange={(e) => setDraft({ ...draft, medium: e.target.value })}>
            {MEDIA.map((x) => <option key={x} value={x}>{x}</option>)}
          </select></div>
        <div><label className="text-[10px] font-bold uppercase text-[#9E9E9E]">Timing</label>
          <input className={`${input} w-full`} value={draft.timingLabel} onChange={(e) => setDraft({ ...draft, timingLabel: e.target.value })} placeholder="e.g. Festival week" /></div>
      </div>
      <div><label className="text-[10px] font-bold uppercase text-[#9E9E9E]">Offer</label>
        <input className={`${input} w-full`} value={draft.offer} onChange={(e) => setDraft({ ...draft, offer: e.target.value })} placeholder="Offer" /></div>

      {/* Message / template. Call: free script. SMS & WhatsApp: pick an APPROVED template — no free typing. */}
      {isCall ? (
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-[10px] font-bold uppercase text-[#9E9E9E]">Call script</label>
            <div className="flex flex-wrap gap-1">
              {NAMED_SLOTS.map((t) => <button key={t.slot} type="button" title={t.label} onClick={() => insertSlot(t.slot)} className="rounded-md border border-[#E0E0E0] bg-white px-2 py-0.5 text-[10.5px] font-semibold text-[#616161] hover:bg-[#F5F5F5]">{t.slot}</button>)}
            </div>
          </div>
          <textarea ref={taRef} className={`${input} mt-1 min-h-[90px] w-full`} value={body} dir="auto"
            onChange={(e) => setDraft({ ...draft, template: e.target.value })} placeholder="Namaste [name]! ..." />
          {body.trim() && (
            <>
              <div className="mt-1.5 text-[10px] font-bold uppercase text-[#9E9E9E]">Preview (sample customer)</div>
              <div className="mt-1 rounded-[10px] bg-[#F5F7F5] px-3 py-2 text-[12.5px] italic leading-[1.6] text-[#424242]" dir="auto" style={{ whiteSpace: "pre-wrap" }}>{preview}</div>
            </>
          )}
        </div>
      ) : isSms ? (
        <SmsPlanEditor draft={draft} setDraft={setDraft} inputCls={input} />
      ) : (
        <WaPlanEditor draft={draft} setDraft={setDraft} inputCls={input} />
      )}
    </div>
  );
}

/** One variable-mapping row list: map N positions to farmer fields (shared by SMS {#var#} and WA {{n}}). */
function VarMap({ label, positions, values, onChange, inputCls, fmtPos }: {
  label: string; positions: number; values: string[]; onChange: (v: string[]) => void; inputCls: string; fmtPos: (i: number) => string;
}) {
  if (positions === 0) return <div className="text-[11.5px] text-[#9E9E9E]">This template has no variables — it sends exactly as approved.</div>;
  const set = (i: number, tok: string) => onChange(Array.from({ length: positions }, (_, j) => (j === i ? tok : values[j] ?? WA_VAR_TOKENS[0].key)));
  return (
    <div>
      <label className="text-[10px] font-bold uppercase text-[#9E9E9E]">{label}</label>
      <div className="mt-1 flex flex-col gap-1.5">
        {Array.from({ length: positions }, (_, i) => (
          <div key={i} className="flex items-center gap-2">
            <span className="w-12 shrink-0 text-[11px] font-mono font-bold text-[#616161]">{fmtPos(i)}</span>
            <select className={`${inputCls} flex-1`} value={values[i] ?? WA_VAR_TOKENS[0].key} onChange={(e) => set(i, e.target.value)}>
              {WA_VAR_TOKENS.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
            </select>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * SMS DLT template picker — syncs the account's approved templates from ZapSMS and lets the user
 * pick one (fills the DLT id + offers to load the approved text). Manual id entry stays as a fallback.
 */
/**
 * SMS comm plan: pick an APPROVED DLT template — the body is locked to the approved content and its
 * `{#var#}` positions are mapped to farmer fields. No free typing (DLT compliance). Legacy plans whose
 * id isn't in the synced approved list are shown read-only with a prompt to switch.
 */
function SmsPlanEditor({ draft, setDraft, inputCls }: { draft: CommTemplateVM; setDraft: (t: CommTemplateVM) => void; inputCls: string }) {
  const [tpls, setTpls] = useState<SmsTemplateVM[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, start] = useTransition();
  const load = () => start(async () => {
    setErr(null);
    const r = await getSmsTemplates();
    if (r.ok) setTpls(r.templates); else { setTpls([]); setErr(r.error ?? "Could not load templates."); }
  });
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const curId = (draft.dltTemplateId ?? "").trim();
  const approved = (tpls ?? []).filter((t) => t.approved);
  const selected = (tpls ?? []).find((t) => t.dltTemplateId === curId) ?? null;
  // Legacy = a stored body/id not tied to a synced approved template. We no longer show or use that
  // free-text body — the message can ONLY come from the picker.
  const isLegacy = tpls != null && !selected && !!(draft.template || curId);
  const content = selected ? selected.content : "";
  const positions = countDltVars(content);

  const pick = (id: string) => {
    const t = (tpls ?? []).find((x) => x.dltTemplateId === id);
    if (!t) return;
    const positions = countDltVars(t.content);
    const smsVariables = Array.from({ length: positions }, (_, i) => draft.smsVariables?.[i] ?? WA_VAR_TOKENS[0].key);
    setDraft({ ...draft, dltTemplateId: t.dltTemplateId, template: t.content, smsVariables });
  };
  const previewText = fillDltTemplate(content, draft.smsVariables, SAMPLE_VARS);

  return (
    <div className="rounded-[10px] border border-[#EDE7F6] bg-[#FBFAFF] p-3">
      <div className="flex items-center justify-between">
        <label className="text-[10px] font-bold uppercase text-[#6A1B9A]">DLT SMS template <span className="normal-case text-[#BDBDBD]">— pick an approved one (content is locked)</span></label>
        <button type="button" onClick={load} disabled={loading} className="text-[11px] font-semibold text-[#6A1B9A] hover:underline disabled:opacity-50">{loading ? "Syncing…" : "↻ Sync"}</button>
      </div>

      <select className={`${inputCls} mt-1 w-full bg-white`} value={selected ? curId : ""} disabled={loading}
        onChange={(e) => pick(e.target.value)}>
        <option value="">{loading ? "Loading approved templates…" : approved.length ? "— Pick an approved template —" : "No approved templates found"}</option>
        {approved.map((t) => <option key={t.dltTemplateId} value={t.dltTemplateId}>{t.name} · {t.dltTemplateId}</option>)}
      </select>
      {err && <div className="mt-1.5 text-[11.5px] text-[#C62828]">{err}</div>}
      {!loading && approved.length === 0 && !isLegacy && (
        <div className="mt-1.5 text-[11px] text-[#8D6E00]">Approve content templates on your DLT portal — they’ll sync here automatically.</div>
      )}

      {isLegacy && (
        <div className="mt-2 rounded-[8px] border border-[#F2C4C4] bg-[#FDF3F3] p-2.5 text-[11.5px] font-medium text-[#B71C1C]">
          ⚠ This plan isn’t linked to an approved DLT template{curId ? ` (old id ${curId})` : ""}. Pick one above — the carrier rejects any un-approved content (code 129).
        </div>
      )}

      {content && (
        <div className="mt-2 rounded-[8px] border border-[#E0E0E0] bg-white p-2.5">
          <div className="text-[10px] font-bold uppercase text-[#9E9E9E]">Approved content · locked</div>
          <div className="mt-1 text-[12px] leading-[1.5] text-[#424242]" dir="auto" style={{ whiteSpace: "pre-wrap" }}>{content}</div>
        </div>
      )}

      {content && (
        <div className="mt-2">
          <VarMap label={`Map the ${positions} variable${positions === 1 ? "" : "s"} to farmer fields`} positions={positions}
            values={draft.smsVariables ?? []} onChange={(v) => setDraft({ ...draft, smsVariables: v })} inputCls={inputCls} fmtPos={(i) => `#${i + 1}`} />
          {positions > 0 && (
            <>
              <div className="mt-1.5 text-[10px] font-bold uppercase text-[#9E9E9E]">Preview (sample customer)</div>
              <div className="mt-1 rounded-[10px] bg-[#F5F7F5] px-3 py-2 text-[12.5px] italic leading-[1.6] text-[#424242]" dir="auto" style={{ whiteSpace: "pre-wrap" }}>{previewText}</div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** WhatsApp comm plan: pick an APPROVED Meta template. Body is locked; {{n}} positions map to farmer fields. */
function WaPlanEditor({ draft, setDraft, inputCls }: { draft: CommTemplateVM; setDraft: (t: CommTemplateVM) => void; inputCls: string }) {
  const [tpls, setTpls] = useState<WaTemplate[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, start] = useTransition();
  const load = () => start(async () => {
    setErr(null);
    const r = await listTemplates();
    if (r.ok && r.templates) setTpls(r.templates); else { setTpls([]); setErr(r.error ?? "Could not load templates."); }
  });
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const approved = (tpls ?? []).filter((t) => t.status === "APPROVED");
  const curName = (draft.waTemplateName ?? "").trim();
  const selected = (tpls ?? []).find((t) => t.name === curName) ?? null;
  const isLegacy = !!(curName && !selected);
  const body = selected ? selected.body : draft.template;
  const positions = waVarCount(body);

  const pick = (name: string) => {
    const t = (tpls ?? []).find((x) => x.name === name);
    if (!t) return;
    const positions = waVarCount(t.body);
    const waVariables = Array.from({ length: positions }, (_, i) => draft.waVariables?.[i] ?? WA_VAR_TOKENS[0].key);
    setDraft({ ...draft, waTemplateName: t.name, waLanguage: t.language, template: t.body, waVariables });
  };
  const previewText = fillWaPreview(body, draft.waVariables);

  return (
    <div className="rounded-[10px] border border-[#E0F2E9] bg-[#F7FCF9] p-3">
      <div className="flex items-center justify-between">
        <label className="text-[10px] font-bold uppercase text-[#0B8A3D]">WhatsApp template <span className="normal-case text-[#BDBDBD]">— pick an approved one</span></label>
        <button type="button" onClick={load} disabled={loading} className="text-[11px] font-semibold text-[#0B8A3D] hover:underline disabled:opacity-50">{loading ? "Syncing…" : "↻ Sync"}</button>
      </div>

      <select className={`${inputCls} mt-1 w-full bg-white`} value={selected ? curName : ""} disabled={loading}
        onChange={(e) => pick(e.target.value)}>
        <option value="">{loading ? "Loading approved templates…" : approved.length ? "— Pick an approved template —" : "No approved templates found"}</option>
        {approved.map((t) => <option key={`${t.name}-${t.language}`} value={t.name}>{t.name} ({t.language})</option>)}
      </select>
      {err && <div className="mt-1.5 text-[11.5px] text-[#C62828]">{err}</div>}
      <div className="mt-1.5 text-[11px] text-[#607D8B]">Create &amp; approve new templates in <b>Settings → WhatsApp Templates</b>; approved ones appear here.</div>

      {isLegacy && (
        <div className="mt-2 rounded-[8px] border border-[#FFE0B2] bg-[#FFFDF7] p-2.5 text-[11.5px] text-[#8D6E00]">
          ⚠ “{curName}” isn’t in the approved list (maybe still pending). It stays until you pick an approved template.
        </div>
      )}

      {body && (
        <div className="mt-2 rounded-[8px] border border-[#E0E0E0] bg-white p-2.5">
          <div className="text-[10px] font-bold uppercase text-[#9E9E9E]">Template body · locked</div>
          <div className="mt-1 text-[12px] leading-[1.5] text-[#424242]" dir="auto" style={{ whiteSpace: "pre-wrap" }}>{body}</div>
        </div>
      )}

      {body && (
        <div className="mt-2">
          <VarMap label={`Map the ${positions} variable${positions === 1 ? "" : "s"} to farmer fields`} positions={positions}
            values={draft.waVariables ?? []} onChange={(v) => setDraft({ ...draft, waVariables: v })} inputCls={inputCls} fmtPos={(i) => `{{${i + 1}}}`} />
          {positions > 0 && (
            <>
              <div className="mt-1.5 text-[10px] font-bold uppercase text-[#9E9E9E]">Preview (sample customer)</div>
              <div className="mt-1 rounded-[10px] bg-[#F5F7F5] px-3 py-2 text-[12.5px] italic leading-[1.6] text-[#424242]" dir="auto" style={{ whiteSpace: "pre-wrap" }}>{previewText}</div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Count distinct {{n}} placeholders in a WhatsApp template body. */
function waVarCount(body: string): number {
  return new Set((body.match(/\{\{\s*(\d+)\s*\}\}/g) ?? []).map((x) => x.replace(/\D/g, ""))).size;
}
/** Fill {{1}},{{2}}… in a WA body with sample values, in the mapped-token order. */
function fillWaPreview(body: string, waVariables: string[] | null | undefined): string {
  return body.replace(/\{\{\s*(\d+)\s*\}\}/g, (_m, d) => {
    const tok = (waVariables ?? [])[Number(d) - 1];
    return tok ? (SAMPLE_VARS[tok] ?? `{{${d}}}`) : `{{${d}}}`;
  });
}

const EMPTY_PLAN: CommTemplateVM = { id: 0, name: "", language: "hi", promoType: "General", segment: "REGULAR", segments: [], priority: 5, medium: "WhatsApp", offer: "", timingLabel: "", template: "", dltTemplateId: "", waTemplateName: "", waLanguage: "", waVariables: [], smsVariables: [] };

function CommPlanTab({ templates, templateVars }: { templates: CommTemplateVM[]; templateVars: TemplateVarHint[] }) {
  const [rows, setRows] = useState(templates);
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState<CommTemplateVM | null>(null);
  const [adding, setAdding] = useState(false);
  const [saving, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const { confirm, dialog } = useConfirm();
  // Filters: medium · promotion type · language
  const [fMedium, setFMedium] = useState("All");
  const [fPromo, setFPromo] = useState("");
  const [fLang, setFLang] = useState("");

  const shown = rows.filter((r) =>
    (fMedium === "All" || r.medium.toLowerCase().includes(fMedium.toLowerCase())) &&
    (!fPromo || r.promoType === fPromo) &&
    (!fLang || r.language === fLang));

  const save = () => {
    if (!draft) return;
    // Lock SMS/WhatsApp to a picked template — no plan can be saved without one.
    const med = draft.medium || "WhatsApp";
    if (med === "SMS" && !(draft.dltTemplateId ?? "").trim()) { setErr("Pick an approved DLT template for this SMS plan."); return; }
    if (med === "WhatsApp" && !(draft.waTemplateName ?? "").trim()) { setErr("Pick an approved WhatsApp template for this plan."); return; }
    setErr(null);
    start(async () => {
      const patch = { name: draft.name, language: draft.language, promoType: draft.promoType, segments: draft.segments, medium: draft.medium, offer: draft.offer, timingLabel: draft.timingLabel, template: draft.template, dltTemplateId: (draft.dltTemplateId ?? "").trim() || null, waTemplateName: (draft.waTemplateName ?? "").trim() || null, waLanguage: (draft.waLanguage ?? "").trim() || null, waVariables: draft.waVariables ?? [], smsVariables: draft.smsVariables ?? [] };
      if (adding) {
        const res = await createCommTemplate(patch);
        if (res.ok && res.id != null) { setRows((r) => [...r, { ...draft, id: res.id! }]); setAdding(false); setDraft(null); }
        else setErr(res.error ?? "Failed");
      } else {
        const res = await saveCommTemplate(draft.id, patch);
        if (res.ok) { setRows((r) => r.map((x) => (x.id === draft.id ? draft : x))); setEditing(null); setDraft(null); }
        else setErr(res.error ?? "Failed");
      }
    });
  };
  const remove = (id: number) =>
    start(async () => { const res = await deleteCommTemplate(id); if (res.ok) setRows((r) => r.filter((x) => x.id !== id)); });
  const askRemove = async (t: CommTemplateVM) => {
    if (await confirm({ title: "Delete this comm plan?", confirmLabel: "Delete comm plan", message: <><b>{t.name || "This comm plan"}</b> will be permanently removed. Campaigns tagged with it lose that template. This can’t be undone.</> })) remove(t.id);
  };
  // Approved Meta template names (templateVars are already filtered to APPROVED on the server).
  const approvedNames = new Set(templateVars.map((v) => v.name));

  return (
    <div className="flex flex-col gap-3.5">
      {dialog}
      <div className="flex flex-wrap items-center gap-2">
        <div className="text-[12.5px] text-[#757575]">Reusable message templates — campaigns are tagged with one or more of these by name. Slots like <b>[name]</b>, <b>[crop]</b>, <b>[Store]</b>, <b>[village]</b>, <b>[number]</b>, <b>[date]</b>, <b>[coupon]</b> fill per customer.</div>
        <button type="button" onClick={() => { setAdding(true); setEditing(null); setDraft({ ...EMPTY_PLAN }); setErr(null); }}
          className="ml-auto rounded-[10px] bg-[#2E7D32] px-4 py-2 text-[13px] font-semibold text-white">+ New comm plan</button>
      </div>

      {/* Filters */}
      <div className={`${CARD} flex flex-wrap items-center gap-2 p-3`}>
        <span className="text-[11px] font-bold uppercase tracking-[0.5px] text-[#9E9E9E]">Filter:</span>
        {MEDIUM_CHIPS.map((m) => (
          <button key={m} type="button" onClick={() => setFMedium(m)}
            className="rounded-full border-[1.5px] px-3 py-1 text-[11.5px] font-semibold"
            style={{ background: fMedium === m ? "#2E7D32" : "#fff", color: fMedium === m ? "#fff" : "#616161", borderColor: fMedium === m ? "#2E7D32" : "#E0E0E0" }}>{m}</button>
        ))}
        <select value={fPromo} onChange={(e) => setFPromo(e.target.value)} className="rounded-lg border border-[#E0E0E0] bg-white px-2.5 py-1.5 text-[12px] text-[#424242]">
          <option value="">All promotions</option>
          {PROMO_TYPES.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <select value={fLang} onChange={(e) => setFLang(e.target.value)} className="rounded-lg border border-[#E0E0E0] bg-white px-2.5 py-1.5 text-[12px] text-[#424242]">
          <option value="">All languages</option>
          <option value="en">English</option>
          <option value="hi">हिंदी</option>
        </select>
        <span className="text-[11.5px] text-[#9E9E9E]">{shown.length} of {rows.length} plans</span>
      </div>

      {/* New plan */}
      {adding && draft && (
        <div className={`${CARD} border-l-4 border-l-[#2E7D32] p-[18px]`}>
          <div className="mb-2 text-[13px] font-bold text-[#1A1C1A]">New comm plan</div>
          <CommPlanForm draft={draft} setDraft={setDraft} />
          {err && <div className="mt-2 text-[12px] text-[#C62828]">{err}</div>}
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={save} disabled={saving || !draft.name.trim()} className="rounded-[10px] bg-[#2E7D32] px-4 py-2 text-[13px] font-semibold text-white disabled:opacity-50">{saving ? "Saving…" : "Create plan"}</button>
            <button type="button" onClick={() => { setAdding(false); setDraft(null); }} className="rounded-[10px] border border-[#E0E0E0] px-4 py-2 text-[13px] font-semibold text-[#616161]">Cancel</button>
          </div>
        </div>
      )}

      {shown.length === 0 && !adding && <div className={`${CARD} px-4 py-10 text-center text-[13px] text-[#9E9E9E]`}>No comm plans match these filters.</div>}
      {shown.map((t) => {
        const isEditing = editing === t.id;
        const cur = isEditing && draft ? draft : t;
        const segs = cur.segments;
        const m = segMeta(segs[0] ?? "OTHER"); // left-border tint from the first target (neutral when All)
        return (
          <div key={t.id} className={`${CARD} p-[18px]`} style={{ borderLeft: `4px solid ${segs.length ? m.color : "#B0BEC5"}` }}>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <span className="text-[13.5px] font-bold text-[#1A1C1A]">{cur.name || "(unnamed)"}</span>
              {segs.length === 0
                ? <span className="rounded-full bg-[#ECEFF1] px-2.5 py-0.5 text-[10px] font-bold text-[#546E7A]">All segments</span>
                : segs.map((s) => { const sm = segMeta(s); return <span key={s} className="rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ background: sm.bg, color: sm.color }}>{sm.label}</span>; })}
              <span className="rounded-full bg-[#E3F2FD] px-2 py-0.5 text-[10px] font-semibold text-[#1565C0]">{LANG_LABEL[cur.language] ?? cur.language}</span>
              <span className="rounded-full bg-[#F3E5F5] px-2 py-0.5 text-[10px] font-semibold text-[#6A1B9A]">{cur.promoType}</span>
              <span className="text-[11.5px] text-[#616161]">{cur.medium}</span>
              <span className="text-[11.5px] text-[#9E9E9E]">· {cur.timingLabel}</span>
              {/* WhatsApp plans: which approved Meta template is selected (created in Settings). */}
              {t.medium === "WhatsApp" && (
                t.waTemplateName && approvedNames.has(t.waTemplateName)
                  ? <span className="rounded-full bg-[#E8F5E9] px-2 py-0.5 text-[10px] font-bold text-[#2E7D32]">✓ WA approved</span>
                  : t.waTemplateName
                    ? <span className="rounded-full bg-[#FFF8E1] px-2 py-0.5 text-[10px] font-bold text-[#8D6E00]">⏳ WA pending</span>
                    : <span className="rounded-full bg-[#FDECEA] px-2 py-0.5 text-[10px] font-bold text-[#C62828]">⚠ No template</span>
              )}
              {/* SMS plans: DLT template attached? */}
              {t.medium === "SMS" && (
                t.dltTemplateId
                  ? <span className="rounded-full bg-[#EDE7F6] px-2 py-0.5 text-[10px] font-bold text-[#6A1B9A]">DLT set</span>
                  : <span className="rounded-full bg-[#FDECEA] px-2 py-0.5 text-[10px] font-bold text-[#C62828]">⚠ No DLT template</span>
              )}
              <div className="ml-auto flex items-center gap-3">
                <button type="button" onClick={() => { setEditing(isEditing ? null : t.id); setAdding(false); setDraft({ ...t }); setErr(null); }}
                  className="text-[12px] font-semibold text-[#2E7D32] hover:underline">{isEditing ? "Cancel" : "Edit"}</button>
                <button type="button" onClick={() => askRemove(t)} disabled={saving} className="text-[12px] font-semibold text-[#C62828] hover:underline disabled:opacity-50">Delete</button>
              </div>
            </div>
            {isEditing && draft ? (
              <>
                <CommPlanForm draft={draft} setDraft={setDraft} />
                {err && <div className="mt-2 text-[12px] text-[#C62828]">{err}</div>}
                <button type="button" onClick={save} disabled={saving || !draft.name.trim()} className="mt-3 self-start rounded-[10px] bg-[#2E7D32] px-4 py-2 text-[13px] font-semibold text-white disabled:opacity-50">{saving ? "Saving…" : "Save"}</button>
              </>
            ) : (
              <>
                <div className="text-[10px] font-bold uppercase text-[#9E9E9E]">Offer</div>
                <div className="mb-2 text-[12.5px] text-[#424242]">{cur.offer}</div>
                <div className="rounded-[10px] bg-[#FAFFF9] border border-[#E8F5E9] p-3 text-[12.5px] leading-[1.6] text-[#33691E]">{cur.template}</div>
                <div className="mt-2 text-[10px] font-bold uppercase text-[#9E9E9E]">Preview (sample customer)</div>
                <div className="mt-1 rounded-[10px] bg-[#F5F7F5] p-3 text-[12.5px] italic leading-[1.6] text-[#424242]">{samplePreview(cur)}</div>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ══════════════════ Campaigns + tracking (WF4) ══════════════════ */
function CampaignsTab({ campaigns, projects, canManage, initialProjectId, commPlanNames, templates, crops }: { campaigns: CampaignListItem[]; projects: ProjectVM[]; canManage: boolean; initialProjectId?: number; commPlanNames: string[]; templates: CommTemplateVM[]; crops: CropOption[] }) {
  // Chain: arriving via /campaigns?forProject=<id> opens the create form with that project preselected.
  const initialProject = initialProjectId != null ? projects.find((p) => p.id === initialProjectId) ?? null : null;
  const defaultProject = initialProject ?? projects[0] ?? null;
  const router = useRouter();
  // Render the server prop directly (no snapshot state) so router.refresh() shows the new campaign.
  const list = campaigns;
  const [creating, setCreating] = useState(canManage && initialProject != null);
  const [name, setName] = useState("");
  const [projectId, setProjectId] = useState<number | null>(defaultProject?.id ?? null);
  const [clusterIds, setClusterIds] = useState<number[]>(() => defaultProject?.clusters.map((c) => c.id) ?? []); // all = whole project
  const [preview, setPreview] = useState<{ key: string; audience: number; already: number; storeIds: number[] } | null>(null);
  const [commPlans, setCommPlans] = useState<string[]>([]); // every campaign must be tagged with ≥1 comm plan (by name)
  const [testPct, setTestPct] = useState(75); // % of the audience that goes into the contacted TEST group (rest = control)
  // Who works it: officers of the audience's stores are ticked by default; the maker adds/removes people.
  const [cands, setCands] = useState<{ officers: TeamOfficer[]; campaigners: TeamCampaigner[] } | null>(null);
  const [offAdded, setOffAdded] = useState<number[]>([]);
  const [offRemoved, setOffRemoved] = useState<number[]>([]);
  const [camPicked, setCamPicked] = useState<number[]>([]);
  const [startDate, setStart] = useState(defaultProject?.startDate ?? "");
  const [endDate, setEnd] = useState(defaultProject?.endDate ?? "");
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [trackerOf, setTrackerOf] = useState<CampaignListItem | null>(null);
  const [tracker, setTracker] = useState<CampaignTracker | null>(null);
  const [trackerExporting, setTrackerExporting] = useState(false);
  const [trackerLoc, setTrackerLoc] = useState<LocFilter>(EMPTY_LOC); // tracker Region/Store/Village filter (server-side)
  const [trackerReloading, setTrackerReloading] = useState(false);
  const trackerSeq = useRef(0); // drops stale tracker responses when filters change quickly
  const [analyticsOf, setAnalyticsOf] = useState<CampaignListItem | null>(null);
  const [analytics, setAnalytics] = useState<CampaignAnalytics | null>(null);
  const [membersOf, setMembersOf] = useState<CampaignListItem | null>(null);
  const [members, setMembers] = useState<CampaignMemberVM[] | null>(null);
  const [memberRound, setMemberRound] = useState<{ round: number; boughtSkipped: number } | null>(null); // Round 2+: buyers left out
  const [memberPage, setMemberPage] = useState(0);
  const [memberLoc, setMemberLoc] = useState<LocFilter>(EMPTY_LOC); // contact-list Region/Store/Village filter
  const [focusMode, setFocusMode] = useState(false);
  const [broadcasting, setBroadcasting] = useState(false); // admin mass-send panel
  const [bcReload, setBcReload] = useState(0); // bump to refresh broadcast history after a run
  const [historyOf, setHistoryOf] = useState<CampaignListItem | null>(null); // broadcast history modal from a card
  const [focusCurrent, setFocusCurrent] = useState<CampaignMemberVM | null>(null); // Focus view's current farmer → drives the script panel
  const [extendOf, setExtendOf] = useState<CampaignListItem | null>(null);
  const [editOf, setEditOf] = useState<CampaignListItem | null>(null);
  const [phasesOf, setPhasesOf] = useState<CampaignListItem | null>(null); // manager phase setup/board
  const [phaseOutreachOf, setPhaseOutreachOf] = useState<CampaignListItem | null>(null); // phase-routed outreach (all roles)
  const [helpersOf, setHelpersOf] = useState<CampaignListItem | null>(null); // manager: lend officers/RMs to this campaign

  // The comm-plan scripts tagged to the open campaign (by name) — shown as the outreach left panel.
  const scripts = membersOf ? templates.filter((t) => membersOf.commPlans.includes(t.name)) : [];

  const project = projects.find((p) => p.id === projectId) ?? null;
  const wholeProject = !!project && clusterIds.length === project.clusters.length;
  // Exact de-duplicated audience for the chosen set (debounced server count); whole project is known up front.
  const previewKey = `${projectId}:${[...clusterIds].sort((a, b) => a - b).join(",")}`;
  useEffect(() => {
    if (!creating || !projectId || !clusterIds.length) return;
    const t = setTimeout(() => {
      previewCampaignAudience(projectId, clusterIds).then((r) => { if (r.ok) setPreview({ key: previewKey, audience: r.audience ?? 0, already: r.already ?? 0, storeIds: r.storeIds ?? [] }); });
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey, creating]);
  const fresh = preview?.key === previewKey ? preview : null;
  const audience = !clusterIds.length ? 0 : fresh ? fresh.audience : wholeProject ? project?.audienceCount ?? 0 : null;

  useEffect(() => {
    if (creating && !cands) getTeamCandidates().then((r) => { if (r.ok) setCands({ officers: r.officers ?? [], campaigners: r.campaigners ?? [] }); });
  }, [creating, cands]);
  const audienceStores = preview?.storeIds ?? []; // last known (avoids the team flickering while a new count loads)
  const storeSet = new Set(audienceStores);
  const defaultOfficerIds = (cands?.officers ?? []).filter((o) => o.storeId != null && storeSet.has(o.storeId)).map((o) => o.id);
  const removedSet = new Set(offRemoved);
  const team = { officerIds: [...new Set([...defaultOfficerIds.filter((id) => !removedSet.has(id)), ...offAdded])], campaignerIds: camPicked };
  const setTeam = (v: { officerIds: number[]; campaignerIds: number[] }) => {
    const def = new Set(defaultOfficerIds), sel = new Set(v.officerIds);
    setOffAdded(v.officerIds.filter((id) => !def.has(id)));
    setOffRemoved(defaultOfficerIds.filter((id) => !sel.has(id)));
    setCamPicked(v.campaignerIds);
  };

  const pickProject = (id: number) => {
    const p = projects.find((x) => x.id === id) ?? null;
    setProjectId(id); setClusterIds(p?.clusters.map((c) => c.id) ?? []);
    setStart(p?.startDate ?? ""); setEnd(p?.endDate ?? "");
  };

  const toggleCommPlan = (p: string) =>
    setCommPlans((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]));

  const submit = () => {
    if (!projectId) { setMsg("Pick a project first."); return; }
    if (!name.trim()) { setMsg("Name the campaign."); return; }
    if (clusterIds.length === 0) { setMsg("Pick at least one cluster."); return; }
    if (commPlans.length === 0) { setMsg("Tag at least one comm plan."); return; }
    if (!fresh || !cands) { setMsg("Still working out the audience and team — try again in a moment."); return; }
    if (!team.officerIds.length && !team.campaignerIds.length) { setMsg("Pick at least one person to work this campaign."); return; }
    setMsg(null);
    start(async () => {
      const res = await createCampaign({ name, startDate, endDate, projectId, clusterIds: wholeProject ? [] : clusterIds, commPlans, testPct, team });
      if (res.ok) {
        setMsg(`Created "${name}" · ${n(res.members ?? 0)} enrolled${res.skipped ? ` · ${n(res.skipped)} skipped (already in another campaign of this project)` : ""}.`);
        // Close + reset the form, then soft-refresh so the new campaign appears in the list.
        setCreating(false);
        setName(""); setClusterIds(project?.clusters.map((c) => c.id) ?? []); setCommPlans([]); setTestPct(75); setOffAdded([]); setOffRemoved([]); setCamPicked([]);
        // Drop ?forProject= — otherwise the chain deep link re-opens the form on refresh.
        if (initialProjectId != null) router.replace("/campaigns");
        router.refresh();
      } else setMsg(res.error ?? "Failed");
    });
  };
  const loadTracker = (c: CampaignListItem, loc: LocFilter) => {
    const seq = ++trackerSeq.current;
    setTrackerReloading(true);
    getCampaignTracker(c.id, locActive(loc) ? loc : undefined).then((t) => {
      if (seq !== trackerSeq.current) return;
      setTracker(t); setTrackerReloading(false);
    });
  };
  const openTracker = (c: CampaignListItem) => { setTrackerOf(c); setTracker(null); setTrackerLoc(EMPTY_LOC); loadTracker(c, EMPTY_LOC); };
  const changeTrackerLoc = (f: LocFilter) => { setTrackerLoc(f); if (trackerOf) loadTracker(trackerOf, f); };
  const openAnalytics = (c: CampaignListItem) => { setAnalyticsOf(c); setAnalytics(null); getCampaignAnalytics(c.id).then(setAnalytics); };
  const openMembers = (c: CampaignListItem) => { setMembersOf(c); setMembers(null); setMemberPage(0); setMemberLoc(EMPTY_LOC); setFocusMode(false); setMemberRound(null); getCampaignContactList(c.id).then((r) => { setMembers(r.members); setMemberRound({ round: r.round, boughtSkipped: r.boughtSkipped }); }); };
  const inMemberLoc = locMatcher(memberLoc);
  const visibleMembers = members && locActive(memberLoc) ? members.filter(inMemberLoc) : members;
  const patchMember = (u: CampaignMemberVM) => setMembers((list) => list?.map((x) => (x.id === u.id ? u : x)) ?? null);

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <div className="text-[13px] text-[#757575]">
          {canManage
            ? "Run a campaign on a project — all its clusters, or any set of them you pick. Farmers already in another campaign of the same project are skipped — no double-contact."
            : "Your campaigns — showing only the farmers enrolled from your store / district."}
        </div>
        {canManage && <button type="button" onClick={() => setCreating((v) => !v)} disabled={projects.length === 0} className="rounded-[10px] bg-[#2E7D32] px-4 py-2 text-[13px] font-semibold text-white disabled:opacity-50">{creating ? "Close" : "+ New campaign"}</button>}
      </div>

      {canManage && projects.length === 0 && (
        <div className="mb-3 rounded-[10px] border border-[#FFE0B2] bg-[#FFF8E1] px-3.5 py-2.5 text-[12.5px] text-[#8D6E00]">
          Create a project first (Projects page) — campaigns run on a project or one of its clusters.
        </div>
      )}

      {canManage && creating && project && (
        <div className={`${CARD} mb-4 p-[18px]`}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div><label className="text-[11px] font-semibold uppercase text-[#9E9E9E]">Name</label><input className="mt-1 w-full rounded-lg border border-[#E0E0E0] px-3 py-2 text-[13px]" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Kharif HNI Push" /></div>
            <div><label className="text-[11px] font-semibold uppercase text-[#9E9E9E]">Start</label><input type="date" min={project.startDate ?? undefined} max={project.endDate ?? undefined} className="mt-1 w-full rounded-lg border border-[#E0E0E0] px-3 py-2 text-[13px]" value={startDate} onChange={(e) => setStart(e.target.value)} /></div>
            <div><label className="text-[11px] font-semibold uppercase text-[#9E9E9E]">End</label><input type="date" min={startDate || project.startDate || undefined} max={project.endDate ?? undefined} className="mt-1 w-full rounded-lg border border-[#E0E0E0] px-3 py-2 text-[13px]" value={endDate} onChange={(e) => setEnd(e.target.value)} /></div>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="text-[11px] font-semibold uppercase text-[#9E9E9E]">Project</label>
              <select className="mt-1 w-full rounded-lg border border-[#E0E0E0] bg-white px-2.5 py-2 text-[13px]" value={projectId ?? ""} onChange={(e) => pickProject(Number(e.target.value))}>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}{p.startDate ? ` (${p.startDate} → ${p.endDate})` : ""}</option>)}
              </select>
            </div>
            <div>
              <label className="text-[11px] font-semibold uppercase text-[#9E9E9E]">Scope — clusters</label>
              <ClusterMultiSelect options={project.clusters} value={clusterIds} onChange={setClusterIds} />
            </div>
          </div>
          <div className="mt-2 text-[11px] text-[#9E9E9E]">Campaign dates must fall within the project window{project.endDate ? ` (${project.startDate} → ${project.endDate})` : ""}. To run past the project end, extend the project first.</div>
          {/* Required: every campaign is tagged with one or more comm plans (by name) */}
          <div className="mt-3">
            <label className="text-[11px] font-semibold uppercase text-[#9E9E9E]">Comm plans <span className="normal-case text-[#C62828]">*</span> — tag one or more</label>
            {commPlanNames.length === 0 ? (
              <div className="mt-1 rounded-[10px] border border-[#FFE0B2] bg-[#FFF8E1] px-3 py-2 text-[12px] text-[#8D6E00]">No comm plans yet — create one on the Comm Plan tab first.</div>
            ) : (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {commPlanNames.map((p) => {
                  const on = commPlans.includes(p);
                  return (
                    <button key={p} type="button" onClick={() => toggleCommPlan(p)}
                      className="rounded-full border-[1.5px] px-3 py-1 text-[11.5px] font-semibold"
                      style={{ background: on ? "#2E7D32" : "#fff", color: on ? "#fff" : "#616161", borderColor: on ? "#2E7D32" : "#E0E0E0" }}>
                      {on ? "✓ " : ""}{p}
                    </button>
                  );
                })}
              </div>
            )}
            {commPlans.length > 0 && <div className="mt-1 text-[11px] text-[#2E7D32]">{commPlans.length} tagged</div>}
          </div>
          <div className="mt-3 flex items-center justify-between rounded-[10px] bg-[#F5F7F5] px-4 py-3">
            <div className="text-[12px] text-[#616161]">
              Audience ({wholeProject ? "whole project" : `${clusterIds.length} cluster${clusterIds.length === 1 ? "" : "s"}`}, de-duplicated)
              {fresh && fresh.already > 0 && <div className="text-[11px] text-[#8D6E00]">{n(fresh.already)} already in another campaign of this project — they’ll be skipped (~{n(fresh.audience - fresh.already)} enrolled)</div>}
            </div>
            <div className="text-[18px] font-bold text-[#2E7D32]">{audience == null ? "…" : n(audience)}</div>
          </div>
          {/* Test / Control split — the maker chooses how much of the audience is contacted (test) vs held back (control) */}
          <div className="mt-3 rounded-[10px] bg-[#F5F7F5] px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-[11px] font-semibold uppercase text-[#9E9E9E]">Test / Control split</label>
              <div className="flex items-center gap-3">
                <input type="range" min={0} max={100} step={5} value={testPct} onChange={(e) => setTestPct(Number(e.target.value))}
                  style={{ background: `linear-gradient(to right, #2E7D32 0%, #2E7D32 ${testPct}%, #C62828 ${testPct}%, #C62828 100%)` }}
                  className="h-[6px] w-[220px] cursor-pointer appearance-none rounded-full outline-none [&::-webkit-slider-thumb]:h-[16px] [&::-webkit-slider-thumb]:w-[16px] [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-[#1A1C1A] [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow [&::-moz-range-thumb]:h-[16px] [&::-moz-range-thumb]:w-[16px] [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-[#1A1C1A] [&::-moz-range-thumb]:bg-white" />
                <span className="whitespace-nowrap text-[12px] font-semibold tabular-nums"><span className="text-[#2E7D32]">Test {testPct}%</span> <span className="text-[#BDBDBD]">/</span> <span className="text-[#C62828]">Control {100 - testPct}%</span></span>
              </div>
            </div>
            <div className="mt-1.5 flex justify-between text-[11px]">
              <span className="font-semibold text-[#2E7D32]">~{audience == null ? "…" : n(Math.round(audience * testPct / 100))} contacted (test)</span>
              <span className="font-semibold text-[#C62828]">~{audience == null ? "…" : n(audience - Math.round(audience * testPct / 100))} holdout (control)</span>
            </div>
            <div className="mt-1 text-[10.5px] text-[#9E9E9E]">The <b>test</b> group is contacted; <b>control</b> is held back as the no-contact baseline for uplift. 100/0 = contact everyone (no control); 0/100 = hold everyone back. Default 75 / 25.</div>
          </div>
          {/* Who works this campaign — the picked team (officers of the audience's stores pre-ticked) */}
          <div className="mt-3 rounded-[10px] bg-[#F5F7F5] px-4 py-3">
            <label className="text-[11px] font-semibold uppercase text-[#9E9E9E]">Who works this campaign?</label>
            {!cands || !preview ? (
              <div className="mt-1.5 text-[12px] text-[#9E9E9E]">Loading officers and campaigners…</div>
            ) : (
              <TeamPicker officers={cands.officers} campaigners={cands.campaigners} storeIds={audienceStores}
                value={team} onChange={setTeam} defaultOfficerIds={defaultOfficerIds} />
            )}
          </div>
          <button type="button" onClick={submit} disabled={pending || !name.trim() || commPlans.length === 0 || !fresh || !cands} className="mt-4 rounded-[10px] bg-[#2E7D32] px-5 py-2 text-[13px] font-semibold text-white disabled:opacity-50">{pending ? "Creating…" : "Create & enrol"}</button>
        </div>
      )}
      {msg && <div className="mb-3 rounded-[10px] border border-[#A5D6A7] bg-[#E8F5E9] px-3.5 py-2.5 text-[12.5px] font-medium text-[#2E7D32]">{msg}</div>}

      <div className={`${CARD} overflow-hidden`}>
        {list.length === 0 ? (
          <div className="px-4 py-10 text-center text-[13px] text-[#9E9E9E]">{canManage ? "No campaigns yet." : "No campaigns assigned to your store / district yet."}</div>
        ) : list.map((c) => (
          <div key={c.id} className="flex flex-wrap items-center gap-3 border-b border-[#F5F5F5] px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[13.5px] font-bold text-[#1A1C1A]">{c.name}</span>
                {c.liveRound && (
                  <span title={`Live round: Round ${c.liveRound.ordinal} of ${c.liveRound.total} — ${c.liveRound.name}${c.liveRound.final ? " (final round)" : ""}`}
                    className="inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold"
                    style={{ borderColor: roundColor(c.liveRound.ordinal), color: roundColor(c.liveRound.ordinal) }}>
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: roundColor(c.liveRound.ordinal) }} />
                    Live · Round {c.liveRound.ordinal}{c.liveRound.total > 1 ? ` of ${c.liveRound.total}` : ""}
                  </span>
                )}
                {c.workedBy === "CAMPAIGNERS" && <span className="rounded-full bg-[#E0F7FA] px-2 py-0.5 text-[10px] font-semibold text-[#00838F]">📞 Campaigners only</span>}
                {c.workedBy === "BOTH" && <span className="rounded-full bg-[#F3E5F5] px-2 py-0.5 text-[10px] font-semibold text-[#6A1B9A]">Officers + campaigners</span>}
              </div>
              <div className="text-[11.5px] text-[#9E9E9E]">{c.startDate} → {c.endDate} · {c.target}</div>
              {c.commPlans.length > 0 && (
                <div className="mt-1 flex flex-wrap gap-1">
                  {c.commPlans.map((p) => (
                    <span key={p} className="rounded-full bg-[#E8F5E9] px-2 py-0.5 text-[10px] font-semibold text-[#2E7D32]">💬 {p}</span>
                  ))}
                </div>
              )}
            </div>
            <div className="text-[12px] text-[#616161]">{n(c.members)} farmers</div>
            <button type="button" onClick={() => openMembers(c)} className="rounded-[8px] bg-[#F5F7F5] px-3 py-1.5 text-[12px] font-semibold text-[#1565C0] hover:bg-[#E3F2FD]">{canManage ? "Farmers" : "Contact"}</button>
            <button type="button" onClick={() => openAnalytics(c)} className="rounded-[8px] bg-[#F5F7F5] px-3 py-1.5 text-[12px] font-semibold text-[#00838F] hover:bg-[#E0F7FA]">Analytics</button>
            <button type="button" onClick={() => setPhaseOutreachOf(c)} className="rounded-[8px] bg-[#F5F7F5] px-3 py-1.5 text-[12px] font-semibold text-[#1565C0] hover:bg-[#E3F2FD]">⏱ Round</button>
            {canManage && <button type="button" onClick={() => setPhasesOf(c)} className="rounded-[8px] bg-[#F5F7F5] px-3 py-1.5 text-[12px] font-semibold text-[#E65100] hover:bg-[#FFF3E0]">⚙ Round setup</button>}
            {canManage && <button type="button" onClick={() => openTracker(c)} className="rounded-[8px] bg-[#F5F7F5] px-3 py-1.5 text-[12px] font-semibold text-[#2E7D32] hover:bg-[#E8F5E9]">Campaign Tracker</button>}
            {canManage && <button type="button" onClick={() => setEditOf(c)} className="rounded-[8px] bg-[#F5F7F5] px-3 py-1.5 text-[12px] font-semibold text-[#455A64] hover:bg-[#ECEFF1]">✎ Edit</button>}
            {canManage && <button type="button" onClick={() => setHelpersOf(c)} className="rounded-[8px] bg-[#F5F7F5] px-3 py-1.5 text-[12px] font-semibold text-[#00838F] hover:bg-[#E0F7FA]">👥 Helpers</button>}
            {canManage && <button type="button" onClick={() => setExtendOf(c)} className="rounded-[8px] bg-[#F5F7F5] px-3 py-1.5 text-[12px] font-semibold text-[#6A1B9A] hover:bg-[#F3E5F5]">Extend</button>}
            {canManage && <button type="button" onClick={() => setHistoryOf(c)} className="rounded-[8px] bg-[#F5F7F5] px-3 py-1.5 text-[12px] font-semibold text-[#0B8A3D] hover:bg-[#E8F5E9]">📣 Broadcasts</button>}
          </div>
        ))}
      </div>

      {/* Scoped contact list — outreach (TEST group): list view + one-at-a-time Focus mode */}
      <Modal open={membersOf != null} onClose={() => { setMembersOf(null); setFocusMode(false); setFocusCurrent(null); }} className="max-w-[1180px]">
        {membersOf && (
          <>
            <ModalHeader eyebrow="Campaign · outreach" eyebrowColor="#1565C0" title={membersOf.name}
              subtitle={canManage ? "Contact list (test group)" : "Your farmers — call, then log how you reached them"} onClose={() => { setMembersOf(null); setFocusMode(false); setFocusCurrent(null); }} />
            <div className="px-5 py-4">
              {memberRound && memberRound.round >= 2 && (
                <div className="mb-3 rounded-[10px] border border-[#C8E6C9] bg-[#F1F8F1] px-3 py-2 text-[12px] text-[#1B5E20]">
                  <b>Round {memberRound.round}</b> — only farmers who haven&apos;t bought yet are listed.
                  {memberRound.boughtSkipped > 0 && <> {memberRound.boughtSkipped.toLocaleString("en-IN")} farmer{memberRound.boughtSkipped === 1 ? "" : "s"} who already bought during the campaign {memberRound.boughtSkipped === 1 ? "is" : "are"} left out (and skipped by Mass send).</>}
                </div>
              )}
              {members == null ? <div className="py-8 text-center text-[13px] text-[#9E9E9E]">Loading…</div>
                : members.length === 0 ? <div className="py-8 text-center text-[13px] text-[#9E9E9E]">{memberRound && memberRound.boughtSkipped > 0 ? "Everyone here has already bought — nobody left to contact this round." : "No farmers to contact here."}</div>
                : (
                  <div className="flex flex-col gap-4 lg:max-h-[74vh] lg:flex-row">
                    {scripts.length > 0 && (
                      <ScriptPanel scripts={scripts} member={focusMode ? focusCurrent : null}
                        className="lg:w-[330px] lg:shrink-0 lg:overflow-y-auto lg:border-r lg:border-[#F0F0F0] lg:pr-4" />
                    )}
                    <div className="min-w-0 flex-1 lg:overflow-y-auto">
                    <LocationFilterBar items={members} value={memberLoc} onChange={(f) => { setMemberLoc(f); setMemberPage(0); }} className="mb-3 rounded-[10px] bg-[#F5F7F5] p-2.5" />
                    <OutreachProgress members={visibleMembers ?? members} />
                    {canManage && <BroadcastHistory campaignId={membersOf.id} reloadKey={bcReload} />}
                    <div className="mb-3 mt-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="text-[12px] text-[#757575]">{focusMode ? "Focus mode — one farmer at a time" : "Work the list, switch to Focus mode, or open the full-page matrix."}</div>
                      <div className="flex flex-wrap gap-2">
                        {canManage && (
                          <button type="button" onClick={() => setBroadcasting(true)}
                            className="rounded-[10px] bg-[#0B8A3D] px-4 py-2 text-[12.5px] font-bold text-white">📣 Mass send</button>
                        )}
                        <Link href={`/campaigns/${membersOf.id}/outreach`}
                          className="rounded-[10px] bg-[#6A1B9A] px-4 py-2 text-[12.5px] font-bold text-white">⛶ Matrix view</Link>
                        <button type="button" onClick={() => setFocusMode((v) => !v)}
                          className="rounded-[10px] px-4 py-2 text-[12.5px] font-bold text-white" style={{ background: focusMode ? "#616161" : "#1565C0" }}>
                          {focusMode ? "← Back to list" : "▶ Focus mode"}
                        </button>
                      </div>
                    </div>
                    {(visibleMembers ?? members).length === 0
                      ? <div className="rounded-[12px] border border-dashed border-[#E0E0E0] py-8 text-center text-[13px] text-[#9E9E9E]">No farmers in this location — clear the location filters to see everyone.</div>
                      : focusMode
                      ? <FocusMode key={JSON.stringify(memberLoc)} members={visibleMembers ?? members} crops={crops} onChange={patchMember} onExit={() => setFocusMode(false)} onCurrent={setFocusCurrent} commPlans={membersOf?.commPlans ?? []} templates={templates} canSms={canManage} />
                      : (() => {
                          // List view: un-contacted first, reached/unreachable sink to the bottom.
                          const sorted = [...(visibleMembers ?? members)].sort((a, b) => rank(a) - rank(b));
                          const PAGE = 25;
                          const pages = Math.max(1, Math.ceil(sorted.length / PAGE));
                          const page = Math.min(memberPage, pages - 1);
                          const slice = sorted.slice(page * PAGE, page * PAGE + PAGE);
                          return (
                            <>
                              <div className="flex flex-col gap-2.5">
                                {slice.map((m) => <MemberRow key={m.id} member={m} crops={crops} onChange={patchMember} commPlans={membersOf?.commPlans ?? []} templates={templates} canSms={canManage} />)}
                              </div>
                              {pages > 1 && (
                                <div className="mt-3 flex items-center justify-center gap-3">
                                  <button type="button" onClick={() => setMemberPage(Math.max(0, page - 1))} disabled={page === 0}
                                    className="rounded-[8px] border border-[#E0E0E0] px-3 py-1.5 text-[12px] font-semibold text-[#616161] disabled:opacity-40">← Prev</button>
                                  <span className="text-[12px] text-[#757575]">{page * PAGE + 1}–{Math.min((page + 1) * PAGE, sorted.length)} of {n(sorted.length)}</span>
                                  <button type="button" onClick={() => setMemberPage(Math.min(pages - 1, page + 1))} disabled={page >= pages - 1}
                                    className="rounded-[8px] border border-[#E0E0E0] px-3 py-1.5 text-[12px] font-semibold text-[#616161] disabled:opacity-40">Next →</button>
                                </div>
                              )}
                            </>
                          );
                        })()}
                    </div>
                  </div>
                )}
            </div>
          </>
        )}
      </Modal>

      {/* Campaign Tracker (managers only) */}
      <Modal open={trackerOf != null} onClose={() => setTrackerOf(null)} className="w-[96vw] max-w-[1400px] flex flex-col overflow-y-hidden">
        {trackerOf && (
          <>
            <ModalHeader eyebrow="Campaign Tracker" eyebrowColor="#2E7D32" title={trackerOf.name} subtitle="Outreach reach · segment uplift · incremental sales" onClose={() => setTrackerOf(null)} />
            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4">
              <div className="mb-3 flex flex-wrap items-end gap-3">
                {tracker && tracker.locItems.length > 0 && (
                  <LocationFilterBar items={tracker.locItems} value={trackerLoc} onChange={changeTrackerLoc} className="min-w-0 flex-1 rounded-[10px] bg-[#F5F7F5] p-2.5" />
                )}
                <div className="ml-auto flex items-center gap-2">
                {trackerReloading && tracker && <span className="text-[11.5px] text-[#9E9E9E]">Updating…</span>}
                <button type="button" disabled={trackerExporting}
                  title={locActive(trackerLoc) ? "Exports only the farmers in the selected location" : undefined}
                  onClick={async () => {
                    setTrackerExporting(true);
                    try { const r = await exportCampaignTrackerXlsx(trackerOf.id, trackerOf.name, locActive(trackerLoc) ? trackerLoc : undefined); if (r.ok && r.b64 && r.filename) downloadB64(r.b64, r.filename); else alert(r.error ?? "Export failed."); }
                    finally { setTrackerExporting(false); }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-[9px] bg-[#1B5E20] px-3.5 py-1.5 text-[12px] font-semibold text-white hover:bg-[#2E7D32] disabled:opacity-50">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12M7 10l5 5 5-5M5 21h14" /></svg>
                  {trackerExporting ? "Exporting…" : "Export Excel"}
                </button>
                </div>
              </div>
              {tracker == null ? <div className="py-8 text-center text-[13px] text-[#9E9E9E]">Loading…</div>
                : tracker.locFiltered && tracker.reach.testTotal === 0 && tracker.scopes.every((sc) => sc.byValue.length === 0)
                ? <div className="rounded-[12px] border border-dashed border-[#E0E0E0] py-8 text-center text-[13px] text-[#9E9E9E]">No farmers in this location — clear the location filters to see the whole campaign.</div>
                : <TrackerBody t={tracker} />}
            </div>
          </>
        )}
      </Modal>

      {/* Campaign audience Analytics — composition + unique farmer list */}
      <Modal open={analyticsOf != null} onClose={() => setAnalyticsOf(null)} className="max-w-[980px]">
        {analyticsOf && (
          <>
            <ModalHeader eyebrow="Campaign · audience analytics" eyebrowColor="#00838F" title={analyticsOf.name}
              subtitle="Who's enrolled, how outreach is going — and how each round compares" onClose={() => setAnalyticsOf(null)} />
            <div className="max-h-[74vh] overflow-y-auto px-5 py-4">
              {analytics == null ? <div className="py-8 text-center text-[13px] text-[#9E9E9E]">Loading…</div> : <AnalyticsBody a={analytics} campaign={analyticsOf} />}
            </div>
          </>
        )}
      </Modal>

      {extendOf && <ExtendModal campaign={extendOf} project={projects.find((p) => p.id === projectId) ?? null} onClose={() => setExtendOf(null)} />}
      {editOf && <EditCommPlansModal campaign={editOf} commPlanNames={commPlanNames} onClose={() => setEditOf(null)} />}
      {phasesOf && (
        <PhasesPanel campaignId={phasesOf.id} campaignName={phasesOf.name} campaignStart={phasesOf.startDate} campaignEnd={phasesOf.endDate}
          commPlanNames={phasesOf.commPlans ?? []}
          commPlanMediums={Object.fromEntries(templates.map((t) => [t.name, t.medium]))}
          onClose={() => setPhasesOf(null)} />
      )}
      {phaseOutreachOf && (
        <PhaseOutreachPanel campaignId={phaseOutreachOf.id} campaignName={phaseOutreachOf.name} onClose={() => setPhaseOutreachOf(null)} />
      )}
      {helpersOf && (
        <HelpersModal campaignId={helpersOf.id} campaignName={helpersOf.name} onClose={() => setHelpersOf(null)} />
      )}
      {broadcasting && membersOf && (
        <BroadcastPanel campaignId={membersOf.id} campaignName={membersOf.name} commPlans={membersOf.commPlans ?? []} templates={templates} onClose={() => { setBroadcasting(false); setBcReload((k) => k + 1); }} />
      )}
      {historyOf && (
        <Modal open onClose={() => setHistoryOf(null)} className="max-w-[720px]">
          <ModalHeader eyebrow="Campaign · broadcasts" eyebrowColor="#0B8A3D" title={historyOf.name} subtitle="Past mass-sends (SMS / WhatsApp)" onClose={() => setHistoryOf(null)} />
          <div className="px-5 py-4"><BroadcastHistory campaignId={historyOf.id} defaultOpen /></div>
        </Modal>
      )}
    </div>
  );
}

function ExtendModal({ campaign, project, onClose }: { campaign: CampaignListItem; project: ProjectVM | null; onClose: () => void }) {
  const [end, setEnd] = useState(campaign.endDate);
  const [saving, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const save = () => {
    setErr(null);
    start(async () => {
      const res = await extendCampaign(campaign.id, end);
      if (res.ok) location.reload(); else setErr(res.error ?? "Failed");
    });
  };
  return (
    <Modal open onClose={onClose} className="max-w-[440px]">
      <ModalHeader eyebrow="Extend campaign" eyebrowColor="#6A1B9A" title={campaign.name} subtitle={`Currently ends ${campaign.endDate}`} onClose={onClose} />
      <div className="px-5 py-4">
        <label className="text-[11px] font-semibold uppercase text-[#9E9E9E]">New end date</label>
        <input type="date" min={campaign.endDate} max={project?.endDate ?? undefined} className="mt-1 w-full rounded-lg border border-[#E0E0E0] px-3 py-2 text-[13px]" value={end} onChange={(e) => setEnd(e.target.value)} />
        <div className="mt-1 text-[11px] text-[#9E9E9E]">Can't go past the project end. To extend further, extend the project first (Projects page).</div>
        {err && <div className="mt-2 text-[12px] text-[#C62828]">{err}</div>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-[10px] border border-[#E0E0E0] px-4 py-2 text-[13px] font-semibold text-[#616161]">Cancel</button>
          <button type="button" onClick={save} disabled={saving} className="rounded-[10px] bg-[#6A1B9A] px-5 py-2 text-[13px] font-semibold text-white disabled:opacity-50">{saving ? "Extending…" : "Extend"}</button>
        </div>
      </div>
    </Modal>
  );
}

/** Edit which comm plans a campaign is tagged with — add/remove by toggling; must keep at least one. */
function EditCommPlansModal({ campaign, commPlanNames, onClose }: { campaign: CampaignListItem; commPlanNames: string[]; onClose: () => void }) {
  const [selected, setSelected] = useState<string[]>(campaign.commPlans ?? []);
  // Team: loaded on open (legacy campaigns come back reconstructed from the old store rule).
  const [teamData, setTeamData] = useState<{ officers: TeamOfficer[]; campaigners: TeamCampaigner[]; storeIds: number[]; initial: TeamValue } | null>(null);
  const [teamVal, setTeamVal] = useState<TeamValue | null>(null);
  useEffect(() => {
    Promise.all([getTeamCandidates(), getCampaignTeam(campaign.id)]).then(([c, t]) => {
      if (!c.ok || !t.ok) return;
      const initial = { officerIds: t.officerIds ?? [], campaignerIds: t.campaignerIds ?? [] };
      setTeamData({ officers: c.officers ?? [], campaigners: c.campaigners ?? [], storeIds: t.storeIds ?? [], initial });
      setTeamVal(initial);
    });
  }, [campaign.id]);
  const sameSet = (a: number[], b: number[]) => a.length === b.length && a.every((x) => b.includes(x));
  const teamChanged = !!teamData && !!teamVal && (!sameSet(teamVal.officerIds, teamData.initial.officerIds) || !sameSet(teamVal.campaignerIds, teamData.initial.campaignerIds));
  const [saving, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const [deleting, startDel] = useTransition();
  const del = () => {
    setErr(null);
    startDel(async () => {
      const res = await deleteCampaign(campaign.id);
      if (res.ok) location.reload(); else setErr(res.error ?? "Delete failed");
    });
  };
  const toggle = (p: string) => setSelected((s) => (s.includes(p) ? s.filter((x) => x !== p) : [...s, p]));
  // Show every known comm plan, plus any the campaign already has that no longer exist in the catalog.
  const options = [...new Set([...commPlanNames, ...(campaign.commPlans ?? [])])].sort((a, b) => a.localeCompare(b));
  const save = () => {
    setErr(null);
    start(async () => {
      const res = await updateCampaignCommPlans(campaign.id, selected);
      if (!res.ok) { setErr(res.error ?? "Failed"); return; }
      if (teamChanged && teamVal) {
        const w = await setCampaignTeam(campaign.id, teamVal.officerIds, teamVal.campaignerIds);
        if (!w.ok) { setErr(w.error ?? "Failed to update who works it"); return; }
      }
      location.reload();
    });
  };
  return (
    <Modal open onClose={onClose} className="max-w-[640px]">
      <ModalHeader eyebrow="Edit campaign" eyebrowColor="#455A64" title={campaign.name} subtitle="Comm plans and who works this campaign" onClose={onClose} />
      <div className="px-5 py-4">
        <label className="text-[11px] font-semibold uppercase text-[#9E9E9E]">Comm plans <span className="normal-case text-[#C62828]">*</span> — tag one or more</label>
        {options.length === 0 ? (
          <div className="mt-1 rounded-[10px] border border-[#FFE0B2] bg-[#FFF8E1] px-3 py-2 text-[12px] text-[#8D6E00]">No comm plans yet — create one on the Comm Plan tab first.</div>
        ) : (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {options.map((p) => {
              const on = selected.includes(p);
              return (
                <button key={p} type="button" onClick={() => toggle(p)}
                  className="rounded-full border-[1.5px] px-3 py-1 text-[11.5px] font-semibold"
                  style={{ background: on ? "#2E7D32" : "#fff", color: on ? "#fff" : "#616161", borderColor: on ? "#2E7D32" : "#E0E0E0" }}>
                  {on ? "✓ " : ""}{p}
                </button>
              );
            })}
          </div>
        )}
        <div className="mt-1 text-[11px] text-[#2E7D32]">{selected.length} tagged</div>

        <div className="mt-4">
          <label className="text-[11px] font-semibold uppercase text-[#9E9E9E]">Who works this campaign?</label>
          {!teamData || !teamVal ? (
            <div className="mt-1.5 text-[12px] text-[#9E9E9E]">Loading the team…</div>
          ) : (
            <>
              {!campaign.team && <div className="mt-1 text-[11px] text-[#8D6E00]">This campaign uses the old “{campaign.workedBy === "CAMPAIGNERS" ? "campaigners only" : campaign.workedBy === "BOTH" ? "both" : "store officers"}” rule — shown here as the people it currently reaches. Change anyone below and it switches to a picked team.</div>}
              <TeamPicker officers={teamData.officers} campaigners={teamData.campaigners} storeIds={teamData.storeIds} value={teamVal} onChange={setTeamVal}
                defaultOfficerIds={teamData.officers.filter((o) => o.storeId != null && teamData.storeIds.includes(o.storeId)).map((o) => o.id)} />
            </>
          )}
        </div>

        {err && <div className="mt-2 text-[12px] text-[#C62828]">{err}</div>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-[10px] border border-[#E0E0E0] px-4 py-2 text-[13px] font-semibold text-[#616161]">Cancel</button>
          <button type="button" onClick={save} disabled={saving || selected.length === 0 || (!!teamVal && !teamVal.officerIds.length && !teamVal.campaignerIds.length)} className="rounded-[10px] bg-[#2E7D32] px-5 py-2 text-[13px] font-semibold text-white disabled:opacity-50">{saving ? "Saving…" : "Save changes"}</button>
        </div>

        {/* Danger zone — delete the whole campaign (two-step confirm) */}
        <div className="mt-5 rounded-[12px] border border-[#F2C4C4] bg-[#FDF3F3] p-3.5">
          {!confirmDel ? (
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-[12.5px] font-bold text-[#B71C1C]">Delete this campaign</div>
                <div className="text-[11.5px] text-[#8E5252]">Permanently removes the campaign, its {inr(campaign.members)} members and outreach. Message logs are kept.</div>
              </div>
              <button type="button" onClick={() => setConfirmDel(true)} className="shrink-0 rounded-[10px] border-[1.5px] border-[#C62828] px-3.5 py-1.5 text-[12px] font-semibold text-[#C62828] hover:bg-[#FDECEA]">Delete…</button>
            </div>
          ) : (
            <div>
              <div className="text-[12.5px] font-bold text-[#B71C1C]">Delete “{campaign.name}” permanently?</div>
              <div className="mt-0.5 text-[11.5px] text-[#8E5252]">This can’t be undone. {inr(campaign.members)} members and all outreach state will be removed.</div>
              <div className="mt-2.5 flex justify-end gap-2">
                <button type="button" onClick={() => setConfirmDel(false)} disabled={deleting} className="rounded-[10px] border border-[#E0E0E0] px-4 py-2 text-[12.5px] font-semibold text-[#616161] disabled:opacity-50">Keep it</button>
                <button type="button" onClick={del} disabled={deleting} className="rounded-[10px] bg-[#C62828] px-5 py-2 text-[12.5px] font-semibold text-white hover:bg-[#B71C1C] disabled:opacity-50">{deleting ? "Deleting…" : "Yes, delete permanently"}</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

/* ── Outreach: approach tiles, status, phone, progress, list row + Focus mode ──
   (exported pieces are shared with the full-page Matrix view, OutreachMatrix.tsx) */
export const APPROACH_TILES: { key: string; label: string; color: string; bg: string }[] = [
  { key: "CALL", label: "Call", color: "#1565C0", bg: "#E3F2FD" },
  { key: "WHATSAPP", label: "WhatsApp", color: "#1B5E20", bg: "#E8F5E9" },
  { key: "SMS", label: "SMS", color: "#6A1B9A", bg: "#F3E5F5" },
  { key: "IN_PERSON", label: "In-person", color: "#E65100", bg: "#FFF3E0" },
];
export const UNREACHABLE_TILE = { color: "#C62828", bg: "#FDECEA" };
const APPROACH_KEYS = APPROACH_TILES.map((t) => t.key);
/** True if the outcome set contains at least one real approach (⇒ reached). */
export function isApproach(meds: string[]): boolean { return meds.some((m) => APPROACH_KEYS.includes(m)); }
export function mediumLabel(k: string): string { return APPROACH_TILES.find((t) => t.key === k)?.label ?? k; }
/** "Call + WhatsApp" — approaches in tile order, for badges. */
export function mediumsLabel(meds: string[]): string {
  return APPROACH_TILES.filter((t) => meds.includes(t.key)).map((t) => t.label).join(" + ");
}
/** Toggle one outcome in the set: approaches are multi-select; Unreachable is exclusive. */
export function toggleMedium(meds: string[], key: string): string[] {
  if (key === "UNREACHABLE") return meds.includes("UNREACHABLE") ? [] : ["UNREACHABLE"];
  const rest = meds.filter((m) => m !== "UNREACHABLE"); // picking an approach clears Unreachable
  return rest.includes(key) ? rest.filter((m) => m !== key) : [...rest, key];
}
/** Stable key for change detection (order-insensitive). */
export function medKey(meds: string[]): string { return [...meds].sort().join(","); }
export function statusOf(m: CampaignMemberVM): "reached" | "unreachable" | "pending" {
  if (m.reached) return "reached";
  if (m.mediums.includes("UNREACHABLE")) return "unreachable";
  return "pending";
}
/** Value-tier order so the highest-value farmers surface first (HNI → Potential HNI → Regular → No-spend). */
const VALUE_RANK: Record<string, number> = { HNI: 0, POTENTIAL_HNI: 1, REGULAR: 2, NO_SPEND: 3 };
export function valueRank(m: CampaignMemberVM): number {
  const key = m.valueSegment ?? m.segment;
  return VALUE_RANK[key] ?? 4;
}
/** Sort order for the list — un-contacted first (then unreachable, then reached), and WITHIN each of
 *  those, by value tier so HNI farmers are contacted before Potential HNI, Regular, No-spend. */
export function rank(m: CampaignMemberVM): number {
  const s = statusOf(m); const status = s === "pending" ? 0 : s === "unreachable" ? 1 : 2;
  return status * 10 + valueRank(m);
}
/** Normalise an Indian mobile to its last 10 digits for tel:/wa.me links (null if not a usable number). */
export function digits10(mobile: string | null): string | null {
  if (!mobile) return null;
  const d = mobile.replace(/\D/g, "");
  return d.length >= 10 ? d.slice(-10) : null;
}

export function StatusBadge({ member }: { member: CampaignMemberVM }) {
  const s = statusOf(member);
  const who = member.reachedBy ? ` · by ${member.reachedBy}` : "";
  const audit = member.reachedBy ? `Recorded by ${member.reachedBy}${member.reachedByCode ? ` (${member.reachedByCode})` : ""}${member.reachedAt ? ` on ${member.reachedAt}` : ""}` : undefined;
  if (s === "reached")
    return <span title={audit} className="rounded-full bg-[#E8F5E9] px-2.5 py-0.5 text-[10px] font-semibold text-[#2E7D32]">✓ Reached{mediumsLabel(member.mediums) ? ` · ${mediumsLabel(member.mediums)}` : ""}{member.reachedAt ? ` · ${member.reachedAt}` : ""}{who}</span>;
  if (s === "unreachable")
    return <span title={audit} className="rounded-full bg-[#FDECEA] px-2.5 py-0.5 text-[10px] font-semibold text-[#C62828]">Unreachable{member.reachedAt ? ` · ${member.reachedAt}` : ""}{who}</span>;
  return null;
}

/** Prominent, tappable phone number — what officers dial from. Everyone gets Call + the manual
 *  wa.me WhatsApp chat link; only admins get the API send controls (`extra`: SMS / WA API). */
function PhoneBlock({ mobile, big, extra, memberId }: { mobile: string | null; big?: boolean; extra?: ReactNode; memberId?: number }) {
  const d10 = digits10(mobile);
  if (!d10) return (
    <div className="flex flex-wrap items-center gap-3 rounded-[12px] bg-[#FFF8E1] px-4 py-3">
      <span className="text-[13px] font-semibold text-[#8D6E00]">No phone number on file</span>
      {extra && <div className="ml-auto flex gap-2">{extra}</div>}
    </div>
  );
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-[12px] bg-[#F5F8FF] px-4 py-3">
      <CallLink source="CAMPAIGN" phone={mobile} memberId={memberId} className={`flex items-center gap-2 font-bold leading-none tracking-wide text-[#0D47A1] hover:underline ${big ? "text-[32px]" : "text-[24px]"}`}>
        <span className={big ? "text-[24px]" : "text-[18px]"}>📞</span>{mobile}
      </CallLink>
      <div className="ml-auto flex flex-wrap gap-2">
        <CallLink source="CAMPAIGN" phone={mobile} memberId={memberId} className={`rounded-[10px] bg-[#1565C0] font-bold text-white ${big ? "px-5 py-3 text-[14px]" : "px-4 py-2.5 text-[13px]"}`}>Call</CallLink>
        <a href={`https://wa.me/91${d10}`} target="_blank" rel="noopener noreferrer" className={`rounded-[10px] bg-[#1B8A4B] font-bold text-white ${big ? "px-5 py-3 text-[14px]" : "px-4 py-2.5 text-[13px]"}`}>WhatsApp</a>
        {extra}
      </div>
    </div>
  );
}

/** Approach tiles (Call/WhatsApp/SMS/In-person) — MULTI-select — + a right-aligned exclusive Unreachable tile.
 *  Emits the tapped KEY; the parent applies it with a functional update so two fast taps can't drop one. */
function ApproachPicker({ value, onToggle, disabled }: { value: string[]; onToggle: (key: string) => void; disabled?: boolean }) {
  const unreachable = value.includes("UNREACHABLE");
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-[11px] font-semibold uppercase text-[#757575]">How did you reach them? <span className="normal-case text-[#9E9E9E]">(pick all that apply)</span></span>
      {APPROACH_TILES.map((t) => { const on = value.includes(t.key); return (
        <button key={t.key} type="button" disabled={disabled} onClick={() => onToggle(t.key)}
          className="rounded-full border-[1.5px] px-3.5 py-1.5 text-[12.5px] font-semibold disabled:opacity-50"
          style={{ background: on ? t.bg : "#fff", color: on ? t.color : "#616161", borderColor: on ? t.color : "#DADADA" }}>{on ? "✓ " : ""}{t.label}</button>
      ); })}
      <button type="button" disabled={disabled} onClick={() => onToggle("UNREACHABLE")}
        className="ml-auto rounded-full border-[1.5px] px-3.5 py-1.5 text-[12.5px] font-semibold disabled:opacity-50"
        style={{ background: unreachable ? UNREACHABLE_TILE.bg : "#fff", color: unreachable ? UNREACHABLE_TILE.color : "#9E9E9E", borderColor: unreachable ? UNREACHABLE_TILE.color : "#E0E0E0" }}>
        Unreachable
      </button>
    </div>
  );
}

/* ── Interest response: Interested · Not interested · Wants another crop (+ crop) ── */
export const RESPONSE_TILES: { key: string; label: string; color: string; bg: string }[] = [
  { key: "INTERESTED", label: "Interested", color: "#1B5E20", bg: "#E8F5E9" },
  { key: "NOT_INTERESTED", label: "Not interested", color: "#C62828", bg: "#FDECEA" },
  { key: "OTHER_CROP", label: "Wants another crop", color: "#E65100", bg: "#FFF3E0" },
];
export function responseLabel(k: string | null): string { return RESPONSE_TILES.find((t) => t.key === k)?.label ?? ""; }
/** reached = any channel OR any interest response — mirrors the server's derivation. */
export function isReached(mediums: string[], response: string | null): boolean { return isApproach(mediums) || response != null; }

/** The 3 response tiles + a crop dropdown that appears only for "Wants another crop". Single-select. */
export function ResponsePicker({ value, crop, crops, onPick, onCrop, disabled, compact }: {
  value: string | null; crop: string | null; crops: CropOption[]; onPick: (k: string | null) => void; onCrop: (c: string) => void; disabled?: boolean; compact?: boolean;
}) {
  const pad = compact ? "px-2.5 py-1 text-[11px]" : "px-3.5 py-1.5 text-[12.5px]";
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {!compact && <span className="text-[11px] font-semibold uppercase text-[#757575]">What did they say?</span>}
      {RESPONSE_TILES.map((t) => { const on = value === t.key; return (
        <button key={t.key} type="button" disabled={disabled} onClick={() => onPick(on ? null : t.key)}
          className={`rounded-full border-[1.5px] font-semibold disabled:opacity-50 ${pad}`}
          style={{ background: on ? t.bg : "#fff", color: on ? t.color : "#616161", borderColor: on ? t.color : "#DADADA" }}>{on ? "✓ " : ""}{t.label}</button>
      ); })}
      {value === "OTHER_CROP" && (
        <select value={crop ?? ""} onChange={(e) => onCrop(e.target.value)} disabled={disabled}
          className={`rounded-full border-[1.5px] border-[#E65100] bg-[#FFF8F2] font-semibold text-[#E65100] disabled:opacity-50 ${pad}`}>
          <option value="">Which crop?…</option>
          {crops.map((c) => <option key={c.crop} value={c.crop}>{cropLabel(c.crop)}</option>)}
        </select>
      )}
    </div>
  );
}

/** Small pill showing a member's recorded response (with the requested crop for "another crop"). */
export function ResponseBadge({ member }: { member: CampaignMemberVM }) {
  const t = RESPONSE_TILES.find((x) => x.key === member.response);
  if (!t) return null;
  const suffix = member.response === "OTHER_CROP" && member.responseCrop ? `: ${cropLabel(member.responseCrop)}` : "";
  return <span className="rounded-full px-2.5 py-0.5 text-[10px] font-semibold" style={{ background: t.bg, color: t.color }}>{t.label}{suffix}</span>;
}

/** Separate 📣 broadcast marker — a mass send DELIVERED to this farmer (not the same as being reached). */
export function BroadcastBadge({ member }: { member: CampaignMemberVM }) {
  const meds = member.broadcastMediums ?? [];
  if (meds.length === 0) return null;
  const label = meds.map((m) => (m === "WHATSAPP" ? "WhatsApp" : m === "SMS" ? "SMS" : m)).join(" · ");
  return <span title="Delivered via a mass send — not the same as an individual contact" className="rounded-full bg-[#F3E5F5] px-2.5 py-0.5 text-[10px] font-semibold text-[#6A1B9A]">📣 Broadcast · {label}</span>;
}

/** Reached (green) + unreachable (red) progress bar over the whole list. */
export function OutreachProgress({ members }: { members: CampaignMemberVM[] }) {
  const total = members.length;
  const reached = members.filter((m) => m.reached).length;
  const unreachable = members.filter((m) => statusOf(m) === "unreachable").length;
  const left = total - reached - unreachable;
  const broadcast = members.filter((m) => (m.broadcastMediums?.length ?? 0) > 0).length; // delivered via mass send (overlaps reached)
  const pct = (x: number) => (total ? (x / total) * 100 : 0);
  return (
    <div>
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
        <span className="font-semibold text-[#1A1C1A]">{n(total)} to contact</span>
        <span className="text-[#616161]"><b className="text-[#2E7D32]">{n(reached)} reached</b>{unreachable ? <> · <b className="text-[#C62828]">{n(unreachable)} unreachable</b></> : null} · {n(left)} left{broadcast ? <> · <b className="text-[#6A1B9A]">📣 {n(broadcast)} broadcast</b></> : null}</span>
      </div>
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-[#EDEDED]">
        <div style={{ width: `${pct(reached)}%`, background: "#2E7D32" }} />
        <div style={{ width: `${pct(unreachable)}%`, background: "#C62828" }} />
      </div>
    </div>
  );
}

/* ── Call scripts (comm plans tagged to the campaign) — the left-side panel across all outreach views ── */

/** The slots the officer's live context can fill; others stay as amber placeholders to read/fill on the call. */
const SCRIPT_SLOT = /(\[name\]|\[Naam\]|\[Store name\]|\[Store\]|\[number\]|\[gap\]|\[last item\]|\[date\])/gi;

/** Renders a script with its placeholders highlighted. When a member is given, [name]/[Store]/[number]
 *  are filled (green); everything else the officer supplies verbally stays amber. */
export function ScriptText({ template, member }: { template: string; member?: CampaignMemberVM | null }) {
  const nameFirst = member?.name ? member.name.trim().split(/\s+/)[0] : null;
  const fill: Record<string, string | null | undefined> = {
    "[name]": nameFirst,
    "[naam]": nameFirst,
    "[store name]": member?.store,
    "[store]": member?.store,
    "[number]": member?.mobile,
  };
  return (
    <span className="whitespace-pre-wrap">
      {template.split(SCRIPT_SLOT).map((part, i) => {
        if (!/^\[.+\]$/.test(part)) return <span key={i}>{part}</span>;
        const val = fill[part.toLowerCase()];
        return val
          ? <span key={i} className="rounded bg-[#E8F5E9] px-1 font-semibold text-[#1B5E20]">{val}</span>
          : <span key={i} className="rounded bg-[#FFF3E0] px-1 font-semibold text-[#E65100]">{part}</span>;
      })}
    </span>
  );
}

/** Plain-text version (for copy) — fills known slots, leaves the rest as their label. */
function filledPlain(template: string, member?: CampaignMemberVM | null): string {
  const first = member?.name ? member.name.trim().split(/\s+/)[0] : null;
  return template
    .replace(/\[(?:name|Naam)\]/gi, first ?? "[name]")
    .replace(/\[Store name\]/gi, member?.store ?? "[Store name]")
    .replace(/\[Store\]/gi, member?.store ?? "[Store]")
    .replace(/\[number\]/gi, member?.mobile ?? "[number]");
}

function CopyScript({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button"
      onClick={() => navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }).catch(() => {})}
      className="mt-1.5 text-[10.5px] font-semibold text-[#6A1B9A] hover:underline">
      {done ? "✓ Copied" : "⧉ Copy"}
    </button>
  );
}

/**
 * Left-side call-script panel: the one-or-many comm plans tagged to this campaign.
 * Pass `member` (Focus view / a specific farmer) to float their segment's script to the top,
 * fill the live slots, and flag the matching script "★ this farmer".
 */
export function ScriptPanel({ scripts, member, className = "" }: { scripts: CommTemplateVM[]; member?: CampaignMemberVM | null; className?: string }) {
  if (scripts.length === 0) return null;
  // A script matches a farmer when it targets All (no segments) or lists the farmer's segment.
  const matches = (s: CommTemplateVM) => member != null && (s.segments.length === 0 || s.segments.includes(member.segment));
  // Farmer's-segment script(s) first when a farmer is in focus; otherwise keep priority order.
  const ordered = member
    ? [...scripts].sort((a, b) => Number(matches(b)) - Number(matches(a)))
    : scripts;
  return (
    <div className={className}>
      <div className="mb-2 flex items-center justify-between">
        <div className="text-[11px] font-bold uppercase tracking-[0.5px] text-[#6A1B9A]">📋 Call script{scripts.length > 1 ? "s" : ""}</div>
        <span className="rounded-full bg-[#F3E5F5] px-2 py-0.5 text-[10px] font-semibold text-[#6A1B9A]">{scripts.length}</span>
      </div>
      {member && <div className="mb-2 text-[11px] text-[#757575]">Reading to <b className="text-[#1A1C1A]">{member.name.split(/\s+/)[0]}</b> · {segMeta(member.segment).label}</div>}
      <div className="flex flex-col gap-2.5">
        {ordered.map((s) => {
          const m = segMeta(s.segments[0] ?? "OTHER");
          const mine = matches(s);
          return (
            <div key={s.id} className="rounded-[12px] border bg-white p-3"
              style={{ borderColor: mine ? m.color : "#ECECEC", borderLeftWidth: 4, borderLeftColor: m.color }}>
              <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                <span className="text-[12.5px] font-bold text-[#1A1C1A]">{s.name || "(script)"}</span>
                {mine && <span className="rounded-full bg-[#E8F5E9] px-1.5 py-0.5 text-[9px] font-bold text-[#2E7D32]">★ THIS FARMER</span>}
              </div>
              <div className="mb-1.5 flex flex-wrap items-center gap-1">
                <span className="rounded-full px-1.5 py-0.5 text-[9px] font-semibold" style={{ background: m.bg, color: m.color }}>{m.label}</span>
                <span className="rounded-full bg-[#E3F2FD] px-1.5 py-0.5 text-[9px] font-semibold text-[#1565C0]">{LANG_LABEL[s.language] ?? s.language}</span>
                <span className="rounded-full bg-[#F3E5F5] px-1.5 py-0.5 text-[9px] font-semibold text-[#6A1B9A]">{s.promoType}</span>
                {s.medium && <span className="text-[10px] text-[#9E9E9E]">{s.medium}</span>}
              </div>
              {s.offer && <div className="mb-1 text-[11px] text-[#616161]"><span className="font-semibold text-[#9E9E9E]">Offer:</span> {s.offer}</div>}
              <div className="rounded-[8px] bg-[#FAFAFA] p-2.5 text-[12.5px] leading-[1.65] text-[#33322E]">
                <ScriptText template={s.template} member={member} />
              </div>
              <CopyScript text={filledPlain(s.template, member)} />
            </div>
          );
        })}
      </div>
      <div className="mt-2 text-[10px] leading-[1.5] text-[#BDBDBD]">Green = filled from this farmer · amber = fill on the call.</div>
    </div>
  );
}

/**
 * Shared per-member outreach state (channels + interest response + note), used by all 3 surfaces.
 * Keeps the two dimensions reconciled: a response clears Unreachable; Unreachable clears the response.
 */
export function useOutreach(member: CampaignMemberVM) {
  const [mediums, setMediums] = useState<string[]>(member.mediums);
  const [comment, setComment] = useState(member.comment ?? "");
  const [response, setResponse] = useState<string | null>(member.response);
  const [crop, setCrop] = useState<string | null>(member.responseCrop);

  const toggleChannel = (k: string) => {
    setMediums((cur) => toggleMedium(cur, k));
    if (k === "UNREACHABLE") { setResponse(null); setCrop(null); } // can't be unreachable AND have a response
  };
  const pickResponse = (k: string | null) => {
    setResponse(k);
    if (k !== "OTHER_CROP") setCrop(null);
    if (k) setMediums((cur) => cur.filter((m) => m !== "UNREACHABLE")); // a response ⇒ they were reached
  };

  const dirty = medKey(mediums) !== medKey(member.mediums) || comment !== (member.comment ?? "")
    || response !== member.response || (crop ?? "") !== (member.responseCrop ?? "");
  const cropMissing = response === "OTHER_CROP" && !crop;
  const effMediums = response ? mediums.filter((m) => m !== "UNREACHABLE") : mediums;
  const patch = { mediums, comment, response, responseCrop: crop };
  const optimistic = (): CampaignMemberVM => ({
    ...member, mediums: effMediums, comment: comment.trim() || null,
    response, responseCrop: response === "OTHER_CROP" ? crop : null, reached: isReached(effMediums, response),
  });
  return { mediums, comment, response, crop, setComment, setCrop, toggleChannel, pickResponse, dirty, cropMissing, patch, optimistic };
}

function MemberRow({ member, crops, onChange, commPlans, templates, canSms }: { member: CampaignMemberVM; crops: CropOption[]; onChange: (m: CampaignMemberVM) => void; commPlans: string[]; templates: CommTemplateVM[]; canSms?: boolean }) {
  const o = useOutreach(member);
  const [pending, start] = useTransition();
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const st = statusOf(member);

  const save = () => {
    if (o.cropMissing) { setErr("Pick which crop they're interested in."); return; }
    setErr(null); setSaved(false);
    start(async () => {
      const res = await markCampaignMember(member.id, o.patch);
      if (res.ok) { onChange(o.optimistic()); setSaved(true); }
      else setErr(res.error ?? "Failed");
    });
  };

  return (
    <div className="rounded-[16px] border p-4" style={{ borderColor: st === "reached" ? "#81C784" : st === "unreachable" ? "#EF9A9A" : "#E8E8E8", background: st === "reached" ? "#F6FFF4" : st === "unreachable" ? "#FEF6F5" : "#fff" }}>
      <div className="mb-2.5 flex flex-wrap items-center gap-2">
        <span className="text-[16px] font-bold text-[#1A1C1A]">{member.name}</span>
        <span className="rounded-full px-2.5 py-0.5 text-[10px] font-semibold" style={{ background: segMeta(member.segment).bg, color: segMeta(member.segment).color }}>{segMeta(member.segment).label}</span>
        <StatusBadge member={member} />
        <PrevRoundTag prev={member.prev} />
        <BroadcastBadge member={member} />
        <ResponseBadge member={member} />
        <span className="text-[12px] text-[#9E9E9E]">{locLine(member) || "—"}{member.store ? ` · ${member.store}` : ""}</span>
      </div>
      <div className="mb-3"><PhoneBlock mobile={member.mobile} memberId={member.id} extra={canSms ? <><SmsSender member={member} commPlans={commPlans} templates={templates} onChange={onChange} /><WaSender member={member} commPlans={commPlans} templates={templates} onChange={onChange} /></> : null} /></div>
      <div className="flex flex-col gap-2.5 rounded-[12px] border border-[#EAEAEA] bg-[#FBFBFB] p-3">
        <ResponsePicker value={o.response} crop={o.crop} crops={crops} onPick={o.pickResponse} onCrop={o.setCrop} disabled={pending} />
        <ApproachPicker value={o.mediums} onToggle={o.toggleChannel} disabled={pending} />
        <textarea value={o.comment} onChange={(e) => o.setComment(e.target.value)} placeholder="Add a note (optional)…"
          rows={2} className="w-full resize-y rounded-lg border border-[#E0E0E0] px-3 py-2 text-[13px]" />
        <div className="flex items-center gap-2">
          <button type="button" onClick={save} disabled={pending || !o.dirty}
            className="rounded-[10px] bg-[#2E7D32] px-5 py-2 text-[13px] font-bold text-white disabled:opacity-40">
            {pending ? "Saving…" : saved && !o.dirty ? "Saved ✓" : "Save"}
          </button>
          {err && <span className="text-[12px] font-semibold text-[#C62828]">{err}</span>}
        </div>
      </div>
    </div>
  );
}

/* ── Focus mode: one farmer at a time (queue: head = current; skip requeues; back re-opens last) ── */
function FocusMode({ members, crops, onChange, onExit, onCurrent, commPlans, templates, canSms }: { members: CampaignMemberVM[]; crops: CropOption[]; onChange: (m: CampaignMemberVM) => void; onExit: () => void; onCurrent?: (m: CampaignMemberVM | null) => void; commPlans: string[]; templates: CommTemplateVM[]; canSms?: boolean }) {
  const [queue, setQueue] = useState<number[]>(() => members.filter((m) => statusOf(m) === "pending").map((m) => m.id));
  const [history, setHistory] = useState<number[]>([]);
  const currentId = queue[0];
  const member = members.find((m) => m.id === currentId) ?? null;

  // Surface the current farmer to the parent so the left script panel can fill/highlight for them.
  useEffect(() => { onCurrent?.(member); return () => onCurrent?.(null); }, [member, onCurrent]);

  const handled = () => { setHistory((h) => [...h, currentId]); setQueue((q) => q.slice(1)); };
  const skip = () => setQueue((q) => (q.length > 1 ? [...q.slice(1), q[0]] : q));
  const back = () => { if (!history.length) return; const id = history[history.length - 1]; setHistory((h) => h.slice(0, -1)); setQueue((q) => [id, ...q.filter((x) => x !== id)]); };

  return (
    <div className="mt-3">
      {member
        ? <FocusCard key={member.id} member={member} crops={crops} onChange={onChange} onHandled={handled} onSkip={skip} onBack={history.length ? back : undefined} remaining={queue.length} commPlans={commPlans} templates={templates} canSms={canSms} />
        : (
          <div className="rounded-[18px] border-2 border-[#A5D6A7] bg-[#F6FFF4] p-10 text-center">
            <div className="text-[20px] font-bold text-[#1B5E20]">All done 🎉</div>
            <div className="mt-1.5 text-[13px] text-[#616161]">You've worked through everyone in this list. Skipped farmers loop back until they're handled.</div>
            <button type="button" onClick={onExit} className="mt-4 rounded-[10px] bg-[#2E7D32] px-6 py-2.5 text-[13px] font-bold text-white">Back to list</button>
          </div>
        )}
    </div>
  );
}

function FocusCard({ member, crops, onChange, onHandled, onSkip, onBack, remaining, commPlans, templates, canSms }: {
  member: CampaignMemberVM; crops: CropOption[]; onChange: (m: CampaignMemberVM) => void; onHandled: () => void; onSkip: () => void; onBack?: () => void; remaining: number; commPlans: string[]; templates: CommTemplateVM[]; canSms?: boolean;
}) {
  const o = useOutreach(member);
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const unreachable = o.mediums.includes("UNREACHABLE");
  const canCommit = o.mediums.length > 0 || o.response != null; // a channel OR a response = handled

  const commit = () => {
    if (!canCommit) return;
    if (o.cropMissing) { setErr("Pick which crop they're interested in."); return; }
    setErr(null);
    start(async () => {
      const res = await markCampaignMember(member.id, o.patch);
      if (res.ok) { onChange(o.optimistic()); onHandled(); }
      else setErr(res.error ?? "Failed");
    });
  };

  return (
    <div className="rounded-[18px] border-2 border-[#E3EAF5] bg-white p-5">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="text-[22px] font-bold text-[#1A1C1A]">{member.name}</span>
        <span className="rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold" style={{ background: segMeta(member.segment).bg, color: segMeta(member.segment).color }}>{segMeta(member.segment).label}</span>
        <StatusBadge member={member} />
        <PrevRoundTag prev={member.prev} />
        <BroadcastBadge member={member} />
        <ResponseBadge member={member} />
        <span className="ml-auto rounded-full bg-[#F5F7F5] px-2.5 py-0.5 text-[11.5px] font-semibold text-[#616161]">{remaining} left</span>
      </div>
      <div className="mb-3 text-[12.5px] text-[#9E9E9E]">{locLine(member) || "—"}{member.store ? ` · ${member.store}` : ""}</div>
      <div className="mb-4"><PhoneBlock mobile={member.mobile} memberId={member.id} big extra={canSms ? <><SmsSender member={member} commPlans={commPlans} templates={templates} onChange={onChange} onSent={onHandled} big /><WaSender member={member} commPlans={commPlans} templates={templates} onChange={onChange} onSent={onHandled} big /></> : null} /></div>
      <div className="flex flex-col gap-3 rounded-[12px] border border-[#EAEAEA] bg-[#FBFBFB] p-3.5">
        <ResponsePicker value={o.response} crop={o.crop} crops={crops} onPick={o.pickResponse} onCrop={o.setCrop} disabled={pending} />
        <ApproachPicker value={o.mediums} onToggle={o.toggleChannel} disabled={pending} />
        <textarea value={o.comment} onChange={(e) => o.setComment(e.target.value)} placeholder="Add a note (optional)…"
          rows={2} className="w-full resize-y rounded-lg border border-[#E0E0E0] px-3 py-2 text-[13px]" />
      </div>
      {err && <div className="mt-2 text-[12px] font-semibold text-[#C62828]">{err}</div>}
      <div className="mt-4 flex items-center gap-2">
        {onBack && <button type="button" onClick={onBack} disabled={pending} className="rounded-[10px] border border-[#E0E0E0] px-4 py-2.5 text-[13px] font-semibold text-[#616161] disabled:opacity-40">← Back</button>}
        <button type="button" onClick={onSkip} disabled={pending} className="rounded-[10px] border border-[#E0E0E0] px-4 py-2.5 text-[13px] font-semibold text-[#616161] disabled:opacity-40">Skip →</button>
        <button type="button" onClick={commit} disabled={pending || !canCommit}
          className="ml-auto rounded-[10px] px-6 py-2.5 text-[13.5px] font-bold text-white disabled:opacity-40"
          style={{ background: unreachable ? "#C62828" : "#2E7D32" }}>
          {pending ? "Saving…" : unreachable ? "Mark unreachable & next" : "Save & next"}
        </button>
      </div>
      {!canCommit && <div className="mt-2 text-right text-[11.5px] text-[#9E9E9E]">Log their response and/or how you reached them — or Skip to come back later.</div>}
    </div>
  );
}

/* ── Campaign Tracker body: reach + real attributed revenue + uplift ── */
function Kpi({ label, value, color }: { label: string; value: string; color?: string }) {
  return <div className="rounded-[10px] bg-[#F5F7F5] px-3 py-2.5"><div className="text-[17px] font-bold" style={{ color: color ?? "#1A1C1A" }}>{value}</div><div className="text-[10.5px] text-[#757575]">{label}</div></div>;
}

/* ── Campaign audience analytics: pie + treemap composition + Segment × Store matrix ── */

const CHART_PALETTE = ["#1565C0", "#2E7D32", "#E65100", "#6A1B9A", "#00838F", "#C62828", "#F9A825", "#5D4037", "#0277BD", "#558B2F", "#AD1457", "#4527A0"];

/** #RRGGBB → rgba() with the given alpha (for tinted matrix cells). */
function hexToRgba(hex: string, a: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return `rgba(0,0,0,${a})`;
  const v = parseInt(m[1], 16);
  return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${a})`;
}

/** Donut pie with legend (label · count · %). Handles the single-slice (100%) case as a full ring. */
function PieCard({ title, data, total }: { title: string; data: { label: string; count: number; color: string }[]; total: number }) {
  const R = 52, r = 30, cx = 60, cy = 60;
  const slices = data.filter((d) => d.count > 0);
  let ang = -Math.PI / 2;
  const arcs = slices.map((d) => {
    const frac = total ? d.count / total : 0;
    const a0 = ang, a1 = ang + frac * 2 * Math.PI;
    ang = a1;
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const pt = (rad: number, an: number) => `${(cx + rad * Math.cos(an)).toFixed(2)},${(cy + rad * Math.sin(an)).toFixed(2)}`;
    const path = `M${pt(R, a0)} A${R},${R} 0 ${large} 1 ${pt(R, a1)} L${pt(r, a1)} A${r},${r} 0 ${large} 0 ${pt(r, a0)} Z`;
    return { path, color: d.color, label: d.label, count: d.count, pct: Math.round(frac * 100) };
  });
  const single = slices.length === 1;
  return (
    <div className={`${CARD} p-3.5`}>
      <div className="mb-2 text-[12px] font-bold text-[#1A1C1A]">{title}</div>
      {slices.length === 0 ? <div className="py-3 text-center text-[11.5px] text-[#BDBDBD]">No data</div> : (
        <div className="flex flex-wrap items-center gap-3">
          <svg viewBox="0 0 120 120" className="h-[120px] w-[120px] shrink-0">
            {single ? (
              <><circle cx={cx} cy={cy} r={R} fill={slices[0].color} /><circle cx={cx} cy={cy} r={r} fill="#fff" /></>
            ) : arcs.map((s) => <path key={s.label} d={s.path} fill={s.color} />)}
          </svg>
          <div className="flex min-w-[130px] flex-1 flex-col gap-1">
            {arcs.map((s) => (
              <div key={s.label} className="flex items-center gap-1.5 text-[11px]">
                <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: s.color }} />
                <span className="truncate text-[#424242]" title={s.label}>{s.label}</span>
                <span className="ml-auto shrink-0 font-semibold text-[#616161]">{n(s.count)} · {s.pct}%</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Horizontal bar chart — for overlapping dimensions (e.g. crops: a farmer can grow several, so
 *  shares don't partition a whole and a pie would mislead). % is share of enrolled farmers. */
function HBarCard({ title, data, total, note }: { title: string; data: { label: string; count: number; color: string }[]; total: number; note?: string }) {
  const shown = data.filter((d) => d.count > 0);
  const max = Math.max(1, ...shown.map((d) => d.count));
  return (
    <div className={`${CARD} p-3.5`}>
      <div className="mb-2 text-[12px] font-bold text-[#1A1C1A]">{title}</div>
      {shown.length === 0 ? <div className="py-3 text-center text-[11.5px] text-[#BDBDBD]">No data</div> : (
        <div className="flex flex-col gap-2">
          {shown.map((d) => (
            <div key={d.label}>
              <div className="flex justify-between text-[11px]">
                <span className="truncate text-[#424242]" title={d.label}>{d.label}</span>
                <span className="ml-2 shrink-0 font-semibold text-[#616161]">{n(d.count)} · {total ? ((d.count / total) * 100).toFixed(1) : "0"}%</span>
              </div>
              <div className="mt-0.5 h-2 rounded-full bg-[#F0F0F0]"><div className="h-2 rounded-full" style={{ width: `${(d.count / max) * 100}%`, background: d.color }} /></div>
            </div>
          ))}
          {note && <div className="mt-1 text-[10px] text-[#9E9E9E]">{note}</div>}
        </div>
      )}
    </div>
  );
}

/** Squarified treemap layout (Bruls et al.) inside a [0..W]×[0..H] box. */
function squarify(items: { label: string; count: number; color: string }[], W: number, H: number) {
  const nodes = items.filter((i) => i.count > 0);
  const total = nodes.reduce((s, i) => s + i.count, 0);
  if (!nodes.length || total <= 0) return [] as { label: string; color: string; count: number; x: number; y: number; w: number; h: number }[];
  const scale = (W * H) / total;
  const scaled = nodes.map((i) => ({ ...i, area: i.count * scale }));
  const out: { label: string; color: string; count: number; x: number; y: number; w: number; h: number }[] = [];
  const worst = (areas: number[], side: number) => {
    const s = areas.reduce((a, b) => a + b, 0);
    const mx = Math.max(...areas), mn = Math.min(...areas);
    return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn));
  };
  let rect = { x: 0, y: 0, w: W, h: H };
  let i = 0;
  while (i < scaled.length) {
    const side = Math.min(rect.w, rect.h);
    let j = i + 1;
    const row = [scaled[i]];
    while (j < scaled.length && worst(row.map((r) => r.area), side) >= worst([...row.map((r) => r.area), scaled[j].area], side)) {
      row.push(scaled[j]); j++;
    }
    const rowArea = row.reduce((a, b) => a + b.area, 0);
    if (rect.w >= rect.h) {
      const colW = rowArea / rect.h;
      let yy = rect.y;
      for (const rr of row) { const rh = rr.area / colW; out.push({ label: rr.label, color: rr.color, count: rr.count, x: rect.x, y: yy, w: colW, h: rh }); yy += rh; }
      rect = { x: rect.x + colW, y: rect.y, w: rect.w - colW, h: rect.h };
    } else {
      const rowH = rowArea / rect.w;
      let xx = rect.x;
      for (const rr of row) { const rw = rr.area / rowH; out.push({ label: rr.label, color: rr.color, count: rr.count, x: xx, y: rect.y, w: rw, h: rowH }); xx += rw; }
      rect = { x: rect.x, y: rect.y + rowH, w: rect.w, h: rect.h - rowH };
    }
    i = j;
  }
  return out;
}

/** Decomposition (treemap) card — rectangles area-proportional to the category's share. */
function TreemapCard({ title, rows, total }: { title: string; rows: { label: string; count: number }[]; total: number }) {
  const W = 100, H = 62;
  const data = rows.map((r, i) => ({ ...r, color: CHART_PALETTE[i % CHART_PALETTE.length] }));
  const cells = squarify(data, W, H);
  const shown = cells.reduce((s, c) => s + c.count, 0);
  return (
    <div className={`${CARD} p-3.5`}>
      <div className="mb-2 flex items-baseline justify-between">
        <span className="text-[12px] font-bold text-[#1A1C1A]">{title}</span>
        {shown < total && <span className="text-[10px] text-[#9E9E9E]">top {rows.length} · {Math.round((shown / total) * 100)}% of audience</span>}
      </div>
      {cells.length === 0 ? <div className="py-3 text-center text-[11.5px] text-[#BDBDBD]">No data</div> : (
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" style={{ aspectRatio: `${W} / ${H}` }}>
          {cells.map((c) => {
            const pct = total ? Math.round((c.count / total) * 100) : 0;
            const fits = c.w > 15 && c.h > 9;
            return (
              <g key={c.label}>
                <rect x={c.x + 0.4} y={c.y + 0.4} width={Math.max(0, c.w - 0.8)} height={Math.max(0, c.h - 0.8)} rx={1.2} fill={c.color}>
                  <title>{`${c.label}: ${n(c.count)} (${pct}%)`}</title>
                </rect>
                {fits && (
                  <text x={c.x + 2} y={c.y + 4.6} fill="#fff" style={{ fontSize: 3.2, fontWeight: 700 }}>
                    <tspan>{c.label.length > c.w / 2.4 ? c.label.slice(0, Math.max(2, Math.floor(c.w / 2.4))) + "…" : c.label}</tspan>
                    <tspan x={c.x + 2} dy={4} style={{ fontSize: 2.8, fontWeight: 500 }}>{n(c.count)} · {pct}%</tspan>
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

/** Segment × Store cross-tab: rows = stores, columns = segments, cells tinted by count. */
function SegStoreMatrix({ valueCols, lifecycleCols, matrix, total }: { valueCols: CampaignAnalytics["valueCols"]; lifecycleCols: CampaignAnalytics["lifecycleCols"]; matrix: CampaignAnalytics["matrix"]; total: number }) {
  const vTot: Record<string, number> = {}, lTot: Record<string, number> = {};
  for (const c of valueCols) vTot[c.key] = matrix.reduce((s, r) => s + (r.value[c.key] ?? 0), 0);
  for (const c of lifecycleCols) lTot[c.key] = matrix.reduce((s, r) => s + (r.lifecycle[c.key] ?? 0), 0);
  const maxCell = Math.max(1, ...matrix.flatMap((r) => [...valueCols.map((c) => r.value[c.key] ?? 0), ...lifecycleCols.map((c) => r.lifecycle[c.key] ?? 0)]));
  const cell = (key: string, v: number, color: string) => (
    <td key={key} className="px-2 py-1.5 text-right tabular-nums" style={{ background: v ? hexToRgba(color, 0.08 + 0.55 * (v / maxCell)) : undefined, color: v ? "#1A1C1A" : "#DADADA" }}>{v || "·"}</td>
  );
  return (
    <div className={`${CARD} overflow-hidden`}>
      <div className="border-b border-[#F0F0F0] px-4 py-2.5 text-[12px] font-bold text-[#1A1C1A]">Store × Value segment + Lifecycle</div>
      <div className="max-h-[46vh] overflow-auto">
        <table className="w-full min-w-[680px] border-collapse text-[11.5px]">
          <thead className="sticky top-0 z-10">
            <tr className="bg-[#FAFAFA] text-[10px] font-bold uppercase tracking-[0.3px] text-[#9E9E9E]">
              <th className="sticky left-0 z-10 bg-[#FAFAFA] px-4 py-2 text-left">Store</th>
              <th className="px-2 py-2 text-left">Region</th>
              {valueCols.map((c) => <th key={c.key} className="px-2 py-2 text-right" style={{ color: c.color }}>{c.label}</th>)}
              <th className="border-l border-[#EEE] px-3 py-2 text-right text-[#1A1C1A]">Segment total</th>
              {lifecycleCols.map((c) => <th key={c.key} className="px-2 py-2 text-right" style={{ color: c.color }}>{c.label}</th>)}
              <th className="border-l border-[#EEE] px-3 py-2 text-right text-[#1A1C1A]">Total</th>
            </tr>
          </thead>
          <tbody>
            {matrix.map((r) => (
              <tr key={r.store} className="border-b border-[#F5F5F5]">
                <td className="sticky left-0 z-10 bg-white px-4 py-1.5 font-semibold text-[#1565C0]">{r.store}</td>
                <td className="px-2 py-1.5 text-left text-[#757575]">{r.region || "—"}</td>
                {valueCols.map((c) => cell("v" + c.key, r.value[c.key] ?? 0, c.color))}
                <td className="border-l border-[#EEE] px-3 py-1.5 text-right font-bold text-[#1A1C1A]">{n(r.total)}</td>
                {lifecycleCols.map((c) => cell("l" + c.key, r.lifecycle[c.key] ?? 0, c.color))}
                <td className="border-l border-[#EEE] px-3 py-1.5 text-right font-bold text-[#1A1C1A]">{n(r.total)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="sticky bottom-0">
            <tr className="border-t border-[#EEE] bg-[#F8F8F8] font-bold text-[#1A1C1A]">
              <td className="sticky left-0 z-10 bg-[#F8F8F8] px-4 py-2">All stores</td>
              <td />
              {valueCols.map((c) => <td key={c.key} className="px-2 py-2 text-right tabular-nums">{n(vTot[c.key])}</td>)}
              <td className="border-l border-[#EEE] px-3 py-2 text-right">{n(total)}</td>
              {lifecycleCols.map((c) => <td key={c.key} className="px-2 py-2 text-right tabular-nums">{n(lTot[c.key])}</td>)}
              <td className="border-l border-[#EEE] px-3 py-2 text-right">{n(total)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

/** Outreach table: Reached + how (Call/WA/SMS/In-person) + still-pending, one row per centre / region / district / village. */
function CallByStoreTable({ rows, title = "Call stats by centre", firstCol = "Centre", subCol = "Region", totalLabel = "All centres", toolbar }: {
  rows: CallRow[]; title?: string; firstCol?: string; subCol?: string | null; totalLabel?: string; toolbar?: ReactNode;
}) {
  const tot = rows.reduce((t, r) => ({
    test: t.test + r.test, reached: t.reached + r.reached, call: t.call + r.call,
    whatsapp: t.whatsapp + r.whatsapp, sms: t.sms + r.sms, inPerson: t.inPerson + r.inPerson, pending: t.pending + r.pending,
  }), { test: 0, reached: 0, call: 0, whatsapp: 0, sms: 0, inPerson: 0, pending: 0 });
  const pct = (r: number, t: number) => (t > 0 ? Math.round((r / t) * 100) : 0);
  const HEAD = "px-2.5 py-1.5 text-right text-[10.5px] font-semibold uppercase tracking-[0.3px] text-[#757575]";
  const CELL = "px-2.5 py-1.5 text-right text-[12px] tabular-nums text-[#424242]";
  return (
    <div className={`${CARD} p-4`}>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <div className="text-[13px] font-bold text-[#1A1C1A]">{title}</div>
        {toolbar ?? <span className="text-[11px] text-[#9E9E9E]">test group · reached &amp; how</span>}
      </div>
      <div className="mb-2 text-[11px] text-[#9E9E9E]">A farmer reached by more than one approach counts under each, so Call/WA/SMS/Visit can exceed Reached.</div>
      <div className="max-h-[440px] overflow-auto">
        <table className="w-full border-collapse">
          <thead className="sticky top-0 bg-white">
            <tr className="border-b border-[#ECECEC]">
              <th className="px-2.5 py-1.5 text-left text-[10.5px] font-semibold uppercase tracking-[0.3px] text-[#757575]">{firstCol}</th>
              {subCol && <th className="px-2.5 py-1.5 text-left text-[10.5px] font-semibold uppercase tracking-[0.3px] text-[#757575]">{subCol}</th>}
              <th className={HEAD}>Test</th>
              <th className={HEAD}>Reached</th>
              <th className={HEAD}>Call</th>
              <th className={HEAD}>WhatsApp</th>
              <th className={HEAD}>SMS</th>
              <th className={HEAD}>In-person</th>
              <th className={HEAD}>Pending</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.store}|${r.sub}`} className="border-b border-[#F5F5F5]">
                <td className="px-2.5 py-1.5 text-left text-[12px] font-semibold text-[#1A1C1A]" title={r.store}>{r.store}</td>
                {subCol && <td className="px-2.5 py-1.5 text-left text-[11.5px] text-[#757575]">{r.sub || "—"}</td>}
                <td className={CELL}>{n(r.test)}</td>
                <td className="px-2.5 py-1.5 text-right text-[12px] tabular-nums font-semibold text-[#2E7D32]">{n(r.reached)} <span className="text-[10px] font-normal text-[#9E9E9E]">({pct(r.reached, r.test)}%)</span></td>
                <td className={CELL}>{n(r.call)}</td>
                <td className={CELL}>{n(r.whatsapp)}</td>
                <td className={CELL}>{n(r.sms)}</td>
                <td className={CELL}>{n(r.inPerson)}</td>
                <td className="px-2.5 py-1.5 text-right text-[12px] tabular-nums text-[#C62828]">{n(r.pending)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-[#E0E0E0] font-semibold">
              <td className="px-2.5 py-1.5 text-left text-[12px] text-[#1A1C1A]">{totalLabel}</td>
              {subCol && <td />}
              <td className={CELL}>{n(tot.test)}</td>
              <td className="px-2.5 py-1.5 text-right text-[12px] tabular-nums font-bold text-[#2E7D32]">{n(tot.reached)} <span className="text-[10px] font-normal text-[#9E9E9E]">({pct(tot.reached, tot.test)}%)</span></td>
              <td className={CELL}>{n(tot.call)}</td>
              <td className={CELL}>{n(tot.whatsapp)}</td>
              <td className={CELL}>{n(tot.sms)}</td>
              <td className={CELL}>{n(tot.inPerson)}</td>
              <td className="px-2.5 py-1.5 text-right text-[12px] tabular-nums text-[#C62828]">{n(tot.pending)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

function AnalyticsBody({ a: initial, campaign }: { a: CampaignAnalytics; campaign: CampaignListItem }) {
  const [rms, setRms] = useState<string[]>([]);
  const [loc, setLoc] = useState<LocFilter>(EMPTY_LOC);
  const [locDim, setLocDim] = useState<"region" | "district" | "village">("region");
  const [data, setData] = useState<CampaignAnalytics>(initial);
  const [reloading, setReloading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const seq = useRef(0);
  const [tab, setTab] = useState<"overview" | "rounds">("overview");
  const [rounds, setRounds] = useState<RoundAnalytics | null>(null);
  const [roundsErr, setRoundsErr] = useState(false);
  const [roundKey, setRoundKey] = useState<string | null>(null); // call-stats round: "1", "2"… or "all"; null = current
  const rseq = useRef(0);

  // Round-by-round data (same RM + location filters), loaded alongside the overview.
  useEffect(() => {
    const mine = ++rseq.current;
    setRoundsErr(false);
    getCampaignRoundAnalytics(campaign.id, rms.length ? rms : undefined, locActive(loc) ? loc : undefined)
      .then((d) => { if (mine === rseq.current) setRounds(d); })
      .catch(() => { if (mine === rseq.current) setRoundsErr(true); });
  }, [rms, loc, campaign.id]);

  // No RM / location filter → parent's already-loaded data; otherwise refetch with the filters (latest wins).
  useEffect(() => {
    const mine = ++seq.current;
    if (!rms.length && !locActive(loc)) { setData(initial); setReloading(false); return; }
    setReloading(true);
    getCampaignAnalytics(campaign.id, rms.length ? rms : undefined, locActive(loc) ? loc : undefined).then((d) => {
      if (mine === seq.current) { setData(d); setReloading(false); }
    });
  }, [rms, loc, initial, campaign.id]);

  const doExport = () => {
    setExporting(true);
    exportCampaignAudienceXlsx(campaign.id, campaign.name, rms.length ? rms : undefined, locActive(loc) ? loc : undefined)
      .then((res) => {
        if (res.ok && res.b64 && res.filename) downloadB64(res.b64, res.filename);
        else alert(res.error ?? "Export failed.");
      })
      .catch(() => alert("Export failed."))
      .finally(() => setExporting(false));
  };

  if (initial.total === 0) return <div className="py-8 text-center text-[13px] text-[#9E9E9E]">No enrolled farmers in your scope for this campaign.</div>;
  const a = data; // render from the (possibly RM-filtered) data
  const rmOptions = initial.rmOptions; // options stay the full set regardless of the active filter
  const cropData = a.byCrop.map((c, i) => ({ label: c.label, count: c.count, color: CHART_PALETTE[i % CHART_PALETTE.length] }));
  // Round picker for the call-stats tables (only once a second round has started).
  const startedRounds = rounds ? rounds.rounds.filter((r) => r.status !== "upcoming") : [];
  const showRoundPick = startedRounds.length >= 2;
  const rk = showRoundPick && roundKey && rounds?.callBy[roundKey] ? roundKey : null;
  const callStore = rk ? rounds!.callBy[rk].store : a.callByStore;
  const callLoc = rk ? rounds!.callBy[rk][locDim] : a.callByLocation[locDim];
  const roundWord = rk === "all" ? "all rounds — reached in any round" : rk ? `round ${rk}` : rounds ? `round ${rounds.currentRound} (current)` : "test group";
  const roundPick = showRoundPick ? (
    <div className="inline-flex flex-wrap rounded-[8px] border border-[#E0E0E0] bg-[#F5F7F5] p-0.5">
      {[...startedRounds.map((r) => String(r.ordinal)), "all"].map((k) => {
        const on = (rk ?? String(rounds!.currentRound)) === k;
        return (
          <button key={k} type="button" onClick={() => setRoundKey(k === String(rounds!.currentRound) ? null : k)}
            className="inline-flex items-center gap-1 rounded-[6px] px-2 py-1 text-[11.5px] font-semibold transition-colors"
            style={{ background: on ? "#fff" : "transparent", color: on ? "#00838F" : "#9E9E9E", boxShadow: on ? "0 1px 2px rgba(0,0,0,0.1)" : "none" }}>
            {k === "all" ? "All rounds" : <><RoundBadge ord={Number(k)} small />{Number(k) === rounds!.currentRound ? "now" : ""}</>}
          </button>
        );
      })}
    </div>
  ) : null;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="text-[22px] font-bold text-[#00838F]">{n(a.total)}</span>
          <span className="text-[13px] text-[#757575]">enrolled farmers{reloading ? " · updating…" : ""}</span>
        </div>
        <div className="flex items-center gap-2">
          {rmOptions.length > 0 && <RmPicker options={rmOptions} selected={rms} onChange={setRms} />}
          <button type="button" onClick={doExport} disabled={exporting}
            className="rounded-[8px] border border-[#00838F] px-3 py-1.5 text-[12px] font-semibold text-[#00838F] hover:bg-[#E0F7FA] disabled:opacity-40">
            {exporting ? "Exporting…" : "⬇ Export to Excel"}
          </button>
        </div>
      </div>

      {initial.locItems.length > 0 && (
        <LocationFilterBar items={initial.locItems} value={loc} onChange={setLoc} className="rounded-[10px] bg-[#F5F7F5] p-2.5" />
      )}

      {/* Overview (composition + call stats) | Rounds (round-by-round comparison) */}
      <div className="flex border-b border-[#ECECEC]">
        {([["overview", "Overview"], ["rounds", "🔁 Rounds"]] as const).map(([k, label]) => (
          <button key={k} type="button" onClick={() => setTab(k)}
            className="-mb-px border-b-2 px-4 py-2 text-[13px] font-semibold transition-colors"
            style={{ borderColor: tab === k ? "#00838F" : "transparent", color: tab === k ? "#00838F" : "#9E9E9E" }}>
            {label}{k === "rounds" && rounds ? <span className="ml-1.5 rounded-full bg-[#E0F7FA] px-1.5 py-[1px] text-[10.5px] text-[#00838F]">{rounds.rounds.length}</span> : null}
          </button>
        ))}
      </div>

      {a.total === 0 ? (
        <div className="rounded-[12px] border border-dashed border-[#E0E0E0] py-8 text-center text-[13px] text-[#9E9E9E]">No farmers for the selected filters — clear them to see all.</div>
      ) : tab === "rounds" ? (
        rounds ? <RoundsTab data={rounds} />
          : <div className="py-8 text-center text-[13px] text-[#9E9E9E]">{roundsErr ? "Couldn't load the round analytics — try again." : "Loading round analytics…"}</div>
      ) : (<>
        {/* Round timeline — headline numbers per round */}
        {rounds && <RoundStrip data={rounds} onOpen={() => setTab("rounds")} />}

        {/* Centre-wise call stats — the per-store outreach breakdown (BDM/RM view) */}
        {callStore.length > 0 && <CallByStoreTable rows={callStore}
          toolbar={<div className="flex flex-wrap items-center gap-2">{roundPick}<span className="text-[11px] text-[#9E9E9E]">{roundWord} · reached &amp; how</span></div>} />}

        {/* Same outreach breakdown by farmer location */}
        {callLoc.length > 0 && (
          <CallByStoreTable rows={callLoc}
            title={`Call stats by ${locDim}`} firstCol={locDim === "region" ? "Region" : locDim === "district" ? "District" : "Village"}
            subCol={locDim === "village" ? "District" : null} totalLabel={`All ${locDim === "village" ? "villages" : locDim === "district" ? "districts" : "regions"}${locDim === "village" && callLoc.length >= 300 ? " (top 300)" : ""}`}
            toolbar={
              <div className="flex flex-wrap items-center gap-2">{roundPick}
              <div className="inline-flex rounded-[8px] border border-[#E0E0E0] bg-[#F5F7F5] p-0.5">
                {(["region", "district", "village"] as const).map((k) => (
                  <button key={k} type="button" onClick={() => setLocDim(k)}
                    className="rounded-[6px] px-2.5 py-1 text-[11.5px] font-semibold capitalize transition-colors"
                    style={{ background: locDim === k ? "#fff" : "transparent", color: locDim === k ? "#00838F" : "#9E9E9E", boxShadow: locDim === k ? "0 1px 2px rgba(0,0,0,0.1)" : "none" }}>
                    {k}
                  </button>
                ))}
              </div>
              </div>
            } />
        )}

        {/* Two independent segment dimensions: value tier + lifecycle */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <PieCard title="By value segment" data={a.byValue.map((s) => ({ label: s.label, count: s.count, color: s.color }))} total={a.total} />
          <PieCard title="By lifecycle" data={a.byLifecycle.map((s) => ({ label: s.label, count: s.count, color: s.color }))} total={a.total} />
        </div>

        {/* Crop bars (crops overlap across farmers, so a bar reads clearer than a pie) */}
        <HBarCard title="By crop (top)" data={cropData} total={a.total} note="% = share of enrolled farmers; a farmer may grow several crops, so these overlap." />

        {/* Decomposition treemaps: store + location */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TreemapCard title="By store" rows={a.byStore} total={a.total} />
          <TreemapCard title="By region" rows={a.byRegion} total={a.total} />
          <TreemapCard title="By district (top)" rows={a.byDistrict} total={a.total} />
          <TreemapCard title="By village (top)" rows={a.byVillage} total={a.total} />
        </div>

        {/* Store × Value + Lifecycle matrix (replaces the farmer list) */}
        <SegStoreMatrix valueCols={a.valueCols} lifecycleCols={a.lifecycleCols} matrix={a.matrix} total={a.total} />
      </>)}
    </div>
  );
}

/** Compact RM multi-select for the campaign Analytics modal. */
function RmPicker({ options, selected, onChange }: { options: string[]; selected: string[]; onChange: (v: string[]) => void }) {
  const text = selected.length === 0 ? "All RMs" : selected.length === 1 ? selected[0] : `${selected.length} RMs`;
  const toggle = (nm: string) => onChange(selected.includes(nm) ? selected.filter((x) => x !== nm) : [...selected, nm]);
  return (
    <details className="group relative">
      <summary className="flex w-[160px] cursor-pointer list-none items-center justify-between gap-1.5 rounded-lg border border-[#E0E0E0] bg-white px-2.5 py-1.5 text-[12px] text-[#424242]">
        <span className={`truncate ${selected.length ? "font-semibold text-[#00838F]" : ""}`}>{text}</span>
        <span className="shrink-0 text-[10px] text-[#9E9E9E] transition-transform group-open:rotate-180">▾</span>
      </summary>
      <div className="absolute right-0 z-30 mt-1 max-h-[300px] w-[240px] overflow-y-auto rounded-lg border border-[#E0E0E0] bg-white p-1 shadow-[0_6px_20px_rgba(0,0,0,0.12)]">
        <button type="button" onClick={() => onChange([])} className="w-full rounded px-2 py-1.5 text-left text-[12.5px] font-semibold hover:bg-[#F5F7F5]" style={selected.length === 0 ? { color: "#00838F" } : { color: "#616161" }}>All RMs</button>
        {options.map((nm) => (
          <label key={nm} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-[12.5px] text-[#424242] hover:bg-[#F5F7F5]">
            <input type="checkbox" checked={selected.includes(nm)} onChange={() => toggle(nm)} style={{ accentColor: "#00838F" }} />
            <span className="truncate" title={nm}>{nm}</span>
          </label>
        ))}
      </div>
    </details>
  );
}

const VIEW_LABEL: Record<MatchView, string> = { coupon: "Coupon", crop: "Crop", total: "All transactions" };
const REACH_DIM_LABEL = { store: "Store", region: "Region", district: "District", village: "Village" } as const;

function TrackerBody({ t }: { t: CampaignTracker }) {
  const a = t.attribution;
  // One round picker drives the whole tracker (outreach + performance). Once a campaign is past Round 1 it
  // opens on the live round, so callers' new-round work shows straight away.
  const liveKey = `R${t.currentRound}`;
  const [scopeKey, setScopeKey] = useState(t.currentRound >= 2 && t.scopes.some((x) => x.key === liveKey) ? liveKey : t.scopes[0]?.key ?? "overall");
  const reachScope = t.reachScopes.find((x) => x.key === scopeKey) ?? t.reachScopes[0];
  const rc = reachScope?.reach ?? t.reach;
  const reachPct = rc.testTotal > 0 ? Math.round((rc.reached / rc.testTotal) * 100) : 0;
  const [view, setView] = useState<MatchView>("total");
  const [axis, setAxis] = useState<"value" | "lifecycle">("value");
  const scope = t.scopes.find((s) => s.key === scopeKey) ?? t.scopes[0];
  const rows = scope ? (axis === "value" ? scope.byValue : scope.byLifecycle) : [];
  // Reached test who bought anything (all-transaction view) in the picked round / all rounds — outreach KPI.
  const payingContacted = scope ? scope.byValue.reduce((s, r) => s + r.views.total.buy, 0) : 0;
  const [reachDim, setReachDim] = useState<keyof typeof REACH_DIM_LABEL>("store");
  const reachRows: { store: string; sub?: string; reached: number; total: number; broadcast: number }[] =
    reachDim === "store" ? rc.byStore : rc.byLocation[reachDim];
  const statusTag = (st: string | null) => st === "current" ? "live" : st === "finished" ? "done" : st === "upcoming" ? "not started" : "";
  return (
    <div className="flex flex-col gap-4">
      {/* Round picker — everything below follows it */}
      {t.scopes.length > 1 && (
        <div className={`${CARD} flex flex-wrap items-center gap-2 p-3`}>
          <span className="text-[11px] font-semibold uppercase text-[#757575]">Show</span>
          {t.scopes.map((x) => {
            const on = scopeKey === x.key;
            return (
              <button key={x.key} type="button" onClick={() => setScopeKey(x.key)}
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-semibold transition-colors"
                style={on ? { background: "#1A3A1A", color: "#fff" } : { background: "#F5F5F5", color: "#616161" }}>
                {x.label}
                {x.roundStatus && (
                  <span className="rounded-full px-1.5 py-[1px] text-[9.5px] font-bold uppercase"
                    style={x.roundStatus === "current" ? { background: on ? "#43A047" : "#E8F5E9", color: on ? "#fff" : "#2E7D32" } : { background: on ? "rgba(255,255,255,0.18)" : "#EEEEEE", color: on ? "#fff" : "#9E9E9E" }}>
                    {statusTag(x.roundStatus)}
                  </span>
                )}
              </button>
            );
          })}
          <span className="ml-auto text-[11px] text-[#9E9E9E]">
            {reachScope?.roundStatus ? "Outreach, responses and sales for this round only." : "All rounds: a farmer reached in any round counts as reached."}
          </span>
          {reachScope && reachScope.boughtBeforeExcluded > 0 && (
            <div className="w-full rounded-[8px] bg-[#F1F8F1] px-2.5 py-1.5 text-[11px] text-[#1B5E20]">
              {reachScope.label.split(" · ")[0]} is measured only on farmers who hadn&apos;t bought yet: everyone who bought before this round started is left out — {n(reachScope.boughtBeforeExcluded)} test farmers, and control farmers the same way — so this round&apos;s test, control and uplift are new buyers only. Rounds now add up to All rounds, which still counts everyone.
            </div>
          )}
        </div>
      )}
      <div className={`${CARD} p-4`}>
        <div className="mb-2 text-[13px] font-bold text-[#1A1C1A]">Outreach{reachScope && reachScope.key !== "overall" ? <span className="ml-1.5 font-semibold text-[#2E7D32]">· {reachScope.label}</span> : null}</div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Kpi label="Test farmers" value={n(rc.testTotal)} />
          <Kpi label={`Reached (${reachPct}%)`} value={n(rc.reached)} color="#2E7D32" />
          <Kpi label="Call·WA·SMS·Visit" value={`${n(rc.byApproach.CALL)}·${n(rc.byApproach.WHATSAPP)}·${n(rc.byApproach.SMS)}·${n(rc.byApproach.IN_PERSON)}`} />
          <Kpi label="Bought (contacted)" value={n(payingContacted)} color="#1565C0" />
        </div>
        <div className="mt-2 text-[11px] text-[#9E9E9E]">A farmer can be reached by more than one approach, so the Call·WA·SMS·Visit counts can add up to more than “Reached”.</div>
        {/* Interest response breakdown (of the reached farmers) */}
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#F0F0F0] pt-3">
          <span className="text-[11px] font-semibold uppercase text-[#757575]">Response</span>
          <span className="rounded-full bg-[#E8F5E9] px-2.5 py-0.5 text-[11.5px] font-semibold text-[#1B5E20]">Interested {n(rc.byResponse.interested)}</span>
          <span className="rounded-full bg-[#FDECEA] px-2.5 py-0.5 text-[11.5px] font-semibold text-[#C62828]">Not interested {n(rc.byResponse.notInterested)}</span>
          <span className="rounded-full bg-[#FFF3E0] px-2.5 py-0.5 text-[11.5px] font-semibold text-[#E65100]">Wants another crop {n(rc.byResponse.otherCrop)}</span>
          {rc.byResponse.noResponse > 0 && <span className="rounded-full bg-[#F5F5F5] px-2.5 py-0.5 text-[11.5px] font-semibold text-[#9E9E9E]">Not logged {n(rc.byResponse.noResponse)}</span>}
        </div>
        {rc.otherCrops.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold uppercase text-[#757575]">Crops requested</span>
            {rc.otherCrops.map((c) => <span key={c.crop} className="rounded-full border border-[#FFCC80] bg-[#FFF8F0] px-2 py-0.5 text-[11px] font-semibold text-[#E65100]">{cropLabel(c.crop)} · {n(c.count)}</span>)}
          </div>
        )}
      </div>

      {/* Outreach progress per store / region / district / village — individually reached / total (TEST group) */}
      {rc.byStore.length > 0 && (
        <div className={`${CARD} p-4`}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="text-[13px] font-bold text-[#1A1C1A]">Reached by {REACH_DIM_LABEL[reachDim].toLowerCase()}</div>
            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-[8px] border border-[#E0E0E0] bg-[#F5F7F5] p-0.5">
                {(Object.keys(REACH_DIM_LABEL) as (keyof typeof REACH_DIM_LABEL)[]).map((k) => (
                  <button key={k} type="button" onClick={() => setReachDim(k)}
                    className="rounded-[6px] px-2.5 py-1 text-[11.5px] font-semibold transition-colors"
                    style={{ background: reachDim === k ? "#fff" : "transparent", color: reachDim === k ? "#2E7D32" : "#9E9E9E", boxShadow: reachDim === k ? "0 1px 2px rgba(0,0,0,0.1)" : "none" }}>
                    {REACH_DIM_LABEL[k]}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-[#9E9E9E]">reached / total</span>
            </div>
          </div>
          <div className="flex max-h-[420px] flex-col gap-2 overflow-y-auto">
            {reachRows.map((s) => {
              const pct = s.total ? Math.round((s.reached / s.total) * 100) : 0;
              return (
                <div key={`${s.store}|${s.sub ?? ""}`} className="flex items-center gap-2.5 text-[12px]">
                  <span className="w-[170px] shrink-0 truncate font-semibold text-[#424242]" title={s.sub ? `${s.store} · ${s.sub}` : s.store}>{s.store}{s.sub ? <span className="ml-1 text-[10.5px] font-normal text-[#9E9E9E]">{s.sub}</span> : null}</span>
                  <div className="relative h-[16px] flex-1 overflow-hidden rounded-[6px] bg-[#F0F0F0]">
                    <div className="absolute inset-y-0 left-0 rounded-[6px] bg-[#2E7D32]" style={{ width: `${pct}%` }} />
                  </div>
                  <span className="w-[74px] shrink-0 text-right tabular-nums text-[#616161]"><b className="text-[#1A1C1A]">{n(s.reached)}</b> / {n(s.total)}</span>
                  <span className="w-[64px] shrink-0 text-right text-[10.5px] text-[#6A1B9A]">{s.broadcast > 0 ? `📣 ${n(s.broadcast)}` : ""}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── Campaign performance: relative uplift by segment, per round or overall, across 3 match views ── */}
      <div className={`${CARD} p-4`}>
        <div className="mb-1 text-[13px] font-bold text-[#1A1C1A]">Campaign performance</div>
        <div className="mb-3 text-[11px] text-[#9E9E9E]">
          Uplift % = (Reach %buy − Control %buy) ÷ Reach %buy. Incremental = uplift × total sales (all transactions, base ₹) — shown as <b>all-test / reached</b>. Buy follows the selected view; total sales is every transaction. Window: {scope?.windowStart} → {scope?.windowEnd} (+30-day tail{scope?.roundStatus ? ", stopping before the next round starts" : ""}). Basis: <b>{a.basisLabel}</b>.
          {scope?.roundStatus
            ? <> <b>This round only:</b> Reach = farmers reached in this round{scope.roundStatus === "current" ? " (so far)" : scope.roundStatus === "upcoming" ? " (round hasn’t started)" : ""}; buys and sales are inside this round’s window.</>
            : <> <b>All rounds:</b> Reach = farmers reached in any round; buys and sales over the whole campaign.</>}
        </div>

        {/* Scope follows the round picker at the top */}
        {t.scopes.length > 1 && scope && (
          <div className="mb-2 text-[11.5px] font-semibold text-[#1A3A1A]">Showing: {scope.label} <span className="font-normal text-[#9E9E9E]">— change it with the picker at the top</span></div>
        )}
        {/* View + axis toggles */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-[8px] border border-[#E0E0E0] bg-[#F5F7F5] p-0.5">
            {(["coupon", "crop", "total"] as MatchView[]).map((v) => (
              <button key={v} type="button" onClick={() => setView(v)}
                className="rounded-[6px] px-2.5 py-1 text-[11.5px] font-semibold transition-colors"
                style={{ background: view === v ? "#fff" : "transparent", color: view === v ? "#2E7D32" : "#9E9E9E", boxShadow: view === v ? "0 1px 2px rgba(0,0,0,0.1)" : "none" }}>
                {VIEW_LABEL[v]}
              </button>
            ))}
          </div>
          <div className="inline-flex rounded-[8px] border border-[#E0E0E0] bg-[#F5F7F5] p-0.5">
            {([["value", VALUE_TITLE], ["lifecycle", LIFECYCLE_TITLE]] as const).map(([k, label]) => (
              <button key={k} type="button" onClick={() => setAxis(k)}
                className="rounded-[6px] px-2.5 py-1 text-[11.5px] font-semibold transition-colors"
                style={{ background: axis === k ? "#fff" : "transparent", color: axis === k ? "#2E7D32" : "#9E9E9E", boxShadow: axis === k ? "0 1px 2px rgba(0,0,0,0.1)" : "none" }}>
                {label}
              </button>
            ))}
          </div>
        </div>
        {view === "coupon" && scope && scope.couponCodes.length === 0 && (
          <div className="mb-2 rounded-[8px] border border-[#FFE0B2] bg-[#FFF8E1] px-3 py-1.5 text-[11px] text-[#8D6E00]">No coupon codes on this {scope.key === "overall" ? "campaign" : "round"} — coupon view reads zero. Add codes on the round to track redemptions.</div>
        )}
        {a.noCatalogMatch && view === "crop" && (
          <div className="mb-2 rounded-[8px] border border-[#FFE0B2] bg-[#FFF8E1] px-3 py-1.5 text-[11px] text-[#8D6E00]">No sales data carries this cluster's crop, so the crop view reads zero — use “All transactions”.</div>
        )}
        <SegTable rows={rows} view={view} />
      </div>

      {/* Broadcast reach — kept separate from individual outreach (mass-send DELIVERY, carrier-confirmed) */}
      <div className={`${CARD} border-[#EDE7F6] p-4`} style={{ background: "#FCFAFF" }}>
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <div className="text-[13px] font-bold text-[#6A1B9A]">📣 Broadcast reach</div>
          <span className="text-[11px] text-[#9E9E9E]">mass send · separate from individual reach · whole campaign (all rounds)</span>
        </div>
        <div className="mt-2 grid grid-cols-3 gap-3">
          <Kpi label="Delivered to" value={n(t.reach.broadcastDelivered)} color="#6A1B9A" />
          <Kpi label="via SMS" value={n(t.reach.byBroadcastChannel.SMS)} />
          <Kpi label="via WhatsApp" value={n(t.reach.byBroadcastChannel.WHATSAPP)} />
        </div>
        <div className="mt-2 text-[11px] text-[#9E9E9E]">Farmers a mass send was <b>delivered</b> to (carrier-confirmed). They stay in the outreach list for individual follow-up and are <b>not</b> counted as “reached”. Sync delivery from a campaign's Broadcast history.</div>
      </div>
    </div>
  );
}

/* ── Segment × view attribution table (Shilpa's spec): relative uplift + incremental (all-test / reached) ── */
function SegTable({ rows, view }: { rows: SegRow[]; view: MatchView }) {
  if (rows.length === 0) return <div className="py-4 text-center text-[12.5px] text-[#9E9E9E]">No members / no sales in this window yet.</div>;
  const pct = (x: number) => `${x}%`;
  const coupon = view === "coupon";
  return (
    <div className="overflow-x-auto"><table className="w-full min-w-[860px] text-right text-[12px]">
      <thead><tr className="border-b border-[#EEE] text-[10px] font-bold uppercase text-[#9E9E9E]">
        <th className="py-2 text-left">Segment</th><th>Test</th><th>Reach</th><th>Buy</th><th>Test %buy</th><th>Reach %buy</th>
        <th>Control</th><th>Ctrl buy</th><th>Ctrl %buy</th><th>Uplift %</th><th>{coupon ? "Coupon revenue ₹" : "Incremental ₹"}</th><th>Total sales</th>
      </tr></thead>
      <tbody>{rows.map((r) => { const c = r.views[view]; return (
        <tr key={r.segment} className="border-b border-[#F5F5F5]">
          <td className="py-2 text-left font-semibold" style={{ color: segMeta(r.segment).color }}>{segMeta(r.segment).label}</td>
          <td>{n(r.test)}</td>
          <td>{n(r.reached)}</td>
          <td className="font-semibold text-[#1A1C1A]">{n(c.buy)}</td>
          <td>{pct(c.testPctBuy)}</td>
          <td>{pct(c.reachPctBuy)}</td>
          <td>{n(r.control)}</td>
          <td>{n(c.controlBuy)}</td>
          <td>{pct(c.controlPctBuy)}</td>
          <td className="font-semibold" style={{ color: c.upliftPct == null ? "#9E9E9E" : c.upliftPct >= 0 ? "#2E7D32" : "#C62828" }}>
            {r.isLeads ? "—" : c.upliftPct == null ? "—" : `${c.upliftPct > 0 ? "+" : ""}${c.upliftPct}%`}
          </td>
          <td className="font-bold text-[#1A1C1A]">{inr(c.incrAllTest)}<div className="text-[10px] font-normal text-[#9E9E9E]">{inr(c.incrReached)} reached</div></td>
          <td className="text-[#1A1C1A]">{inr(r.totalSalesAllTest)}<div className="text-[10px] text-[#9E9E9E]">{inr(r.totalSalesReached)} reached</div></td>
        </tr>
      ); })}</tbody>
    </table>
    <div className="mt-2 text-[10.5px] text-[#9E9E9E]">
      {coupon
        ? "Coupon view: control can't redeem a code, so uplift is n/a (—) — the column shows actual coupon revenue redeemed (base ₹ on coded lines), all-test / reached."
        : "Leads / No-spend: no control comparison — their full sales count as incremental (shown in the Incremental column)."}
    </div>
    </div>
  );
}

/* ══════════════════ Shell ══════════════════ */
export function CampaignsScreen({ templates, campaigns, stores: _stores, projects, canManage, initialProjectId, crops = [], templateVars = [] }: {
  templates: CommTemplateVM[]; campaigns: CampaignListItem[]; stores: StoreLite[]; projects: ProjectVM[]; canManage: boolean; initialProjectId?: number; crops?: CropOption[]; templateVars?: TemplateVarHint[];
}) {
  const [tab, setTab] = useState<"comms" | "campaigns">("campaigns");
  // Officers/RMs get the scoped campaign view only; the comm-plan config is central.
  const TABS: [("comms" | "campaigns"), string][] = canManage
    ? [["campaigns", "Campaigns"], ["comms", "Comm Plan"]]
    : [["campaigns", "Campaigns"]];
  return (
    <div className="animate-[fadeUp_0.4s_ease-out]">
      {canManage && (
        <div className="mb-4 inline-flex flex-wrap rounded-[10px] border border-[#E0E0E0] bg-[#F5F7F5] p-1">
          {TABS.map(([k, label]) => (
            <button key={k} type="button" onClick={() => setTab(k)}
              className="rounded-[8px] px-4 py-2 text-[12.5px] font-semibold transition-colors"
              style={{ background: tab === k ? "#fff" : "transparent", color: tab === k ? "#2E7D32" : "#9E9E9E", boxShadow: tab === k ? "0 1px 3px rgba(0,0,0,0.12)" : "none" }}>
              {label}
            </button>
          ))}
        </div>
      )}
      {tab === "comms" && canManage && <CommPlanTab templates={templates} templateVars={templateVars} />}
      {tab === "campaigns" && <CampaignsTab campaigns={campaigns} projects={projects} canManage={canManage} initialProjectId={initialProjectId} commPlanNames={[...new Set(templates.map((t) => t.name).filter(Boolean))]} templates={templates} crops={crops} />}
    </div>
  );
}
