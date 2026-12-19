"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { getFieldFarmerSales, getFieldFarmerPurchases, exportFieldFarmerSalesXlsx } from "@/app/actions/field-farmer-sales";
import type { FfData, FfFarmer, FfGroup, FfLine, FfOpts } from "@/lib/field-farmer-sales";
import { EMPTY_LOC, type LocFilter } from "@/lib/campaign-location";
import { LocationFilterBar } from "@/components/campaigns/LocationFilter";
import { ClusterMultiSelect } from "@/components/campaigns/ClusterMultiSelect";
import { VisitDateFilter } from "./VisitDateFilter";
import { downloadB64 } from "@/lib/download";
import { CROP_MATCH_LABEL, CROP_MATCH_SOURCES, CROP_SOURCE_TINT, type CropMatchSource } from "@/lib/crop-sources";
import { CallLink } from "@/components/ClickToCall";

const CARD = "rounded-[14px] border border-black/[0.04] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)]";
const n = (x: number) => x.toLocaleString("en-IN");
const inr = (x: number) => `₹${Math.round(x).toLocaleString("en-IN")}`;
const day = (ymd: string | null) => (ymd ? new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-IN", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }) : "—");
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 1000) / 10}%` : "—");

type ListTab = "bought" | "discount" | "none";

/**
 * Farmers added in Field360 (New Visit form — not already in the sales data) and what they bought / what
 * discount they got after being added. Date-added range (From → To, IST), optionally bounding purchases too,
 * plus the campaign Region → Store → Village filter. Role-scoped on the server; Excel is sysadmin-only.
 */
export function FieldFarmerSalesCard({ canExport = false }: { canExport?: boolean }) {
  const [from, setFrom] = useState<string | undefined>();
  const [to, setTo] = useState<string | undefined>();
  const [inRange, setInRange] = useState(false);
  const [fieldOnly, setFieldOnly] = useState(false);
  const [loc, setLoc] = useState<LocFilter>(EMPTY_LOC);
  const [campaignIds, setCampaignIds] = useState<number[]>([]);
  const [campaignGroup, setCampaignGroup] = useState<"TEST" | "CONTROL" | null>(null);
  const [crops, setCrops] = useState<string[]>([]);
  const [cropSources, setCropSources] = useState<CropMatchSource[]>(["sales", "visit"]);
  const [data, setData] = useState<FfData | null>(null);
  const [loading, setLoading] = useState(true);
  const [groupBy, setGroupBy] = useState<"region" | "store">("region");
  const [tab, setTab] = useState<ListTab>("bought");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [lines, setLines] = useState<Record<number, FfLine[] | "loading">>({});
  const [exporting, setExporting] = useState(false);
  const seq = useRef(0);

  const opts: FfOpts = useMemo(() => ({ from, to, fieldOnly, purchasesInRange: fieldOnly && inRange && !!(from || to), loc, campaignIds, campaignGroup: campaignIds.length ? campaignGroup : null, crops, cropSources }), [from, to, fieldOnly, inRange, loc, campaignIds, campaignGroup, crops, cropSources]);

  useEffect(() => {
    const s = ++seq.current;
    setLoading(true);
    setOpen(null); setLines({});
    getFieldFarmerSales(opts)
      .then((d) => { if (s === seq.current) { setData(d); setLoading(false); } })
      .catch(() => { if (s === seq.current) { setData(null); setLoading(false); } });
  }, [opts]);

  const k = data?.kpis;
  const groups: FfGroup[] = data ? (groupBy === "region" ? data.byRegion : data.byStore) : [];

  const list = useMemo(() => {
    if (!data) return [];
    const src = tab === "none" ? data.notBought : tab === "discount" ? data.discounted : data.buyers;
    const term = q.trim().toLowerCase();
    if (!term) return src;
    return src.filter((f) => [f.name, f.mobile, f.village, f.district, f.store, f.code, f.addedBy, f.coupons].some((x) => (x ?? "").toLowerCase().includes(term)));
  }, [data, tab, q]);

  const toggle = (f: FfFarmer) => {
    if (open === f.id) return setOpen(null);
    setOpen(f.id);
    if (f.bills > 0 && !lines[f.id]) {
      setLines((m) => ({ ...m, [f.id]: "loading" }));
      getFieldFarmerPurchases(f.id, opts).then((ls) => setLines((m) => ({ ...m, [f.id]: ls }))).catch(() => setLines((m) => ({ ...m, [f.id]: [] })));
    }
  };

  const doExport = async () => {
    setExporting(true);
    try { const r = await exportFieldFarmerSalesXlsx(opts); if (r.ok && r.b64 && r.filename) downloadB64(r.b64, r.filename); else alert(r.error ?? "Export failed."); }
    finally { setExporting(false); }
  };

  const TABS: [ListTab, string, number][] = data ? [
    ["bought", "Bought", k?.bought ?? 0],
    ["discount", "Got a discount", k?.discFarmers ?? 0],
    ["none", "Not bought yet", data.notBoughtTotal],
  ] : [];

  return (
    <div className={`${CARD} p-5`}>
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <span className="text-[14px] font-bold text-[#1A1C1A]">🧑‍🌾 Farmer purchases &amp; discounts</span>
        <div className="inline-flex rounded-[8px] border border-[#E0E0E0] bg-[#F5F7F5] p-0.5" role="group" aria-label="Which farmers">
          {([[false, "All farmers"], [true, "Added via field visit only"]] as const).map(([v, label]) => (
            <button key={label} type="button" aria-pressed={fieldOnly === v} onClick={() => setFieldOnly(v)}
              className={`rounded-[6px] px-2.5 py-0.5 text-[11.5px] font-semibold ${fieldOnly === v ? "bg-white text-[#1A1C1A] shadow-sm" : "text-[#9E9E9E]"}`}>{label}</button>
          ))}
        </div>
        {canExport && k && k.added > 0 && (
          <button type="button" onClick={doExport} disabled={exporting}
            className="ml-auto rounded-[8px] border border-[#2E7D32] px-2.5 py-1 text-[12px] font-semibold text-[#2E7D32] hover:bg-[#F1F8F1] disabled:opacity-50">
            {exporting ? "Preparing…" : "⬇ Excel"}
          </button>
        )}
      </div>
      <p className="mb-3 text-[12px] text-[#9E9E9E]">
        {fieldOnly
          ? <>Farmers an agri officer added through the New Visit form — people who weren&apos;t already in the sales data — and what they bought after being added. Only bills dated on or after the day a farmer was added count.</>
          : <>Every farmer, however they were added (ERP, Excel upload, New Visit form), with what they bought. The dates pick which bills count.</>}
        {" "}A discount means the bill had an ERP discount or coupon.
      </p>

      <VisitDateFilter label={fieldOnly ? "Date added:" : "Purchase dates:"} minDate={data?.firstAdded ?? null} from={from} to={to}
        onChange={(f, t) => { setFrom(f); setTo(t); }} />
      {fieldOnly && (from || to) && (
        <label className="-mt-1.5 mb-3 flex items-center gap-2 px-1 text-[12px] text-[#424242]">
          <input type="checkbox" checked={inRange} onChange={(e) => setInRange(e.target.checked)} className="accent-[#2E7D32]" />
          Only count purchases made within these dates too
          <span className="text-[11px] text-[#9E9E9E]">(otherwise purchases count from the day added up to today)</span>
        </label>
      )}

      {data && (data.campaignOpts.length > 0 || campaignIds.length > 0) && (
        <div className="mb-3">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase text-[#9E9E9E]">
            <span>Campaign</span>
            {campaignIds.length > 0 && <button type="button" onClick={() => { setCampaignIds([]); setCampaignGroup(null); }} className="text-[10.5px] normal-case text-[#C62828]">clear</button>}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
            <div className="min-w-0 flex-1">
              <ClusterMultiSelect<number> options={data.campaignOpts} value={campaignIds} onChange={setCampaignIds} compact noun="campaigns"
                emptyLabel={`All farmers — no campaign filter (${n(data.campaignOpts.length)} campaigns, ${n(data.campaignOpts.filter((c) => c.count > 0).length)} with Field360 farmers)`} allLabel={`All ${n(data.campaignOpts.length)} campaigns selected`} />
            </div>
            {campaignIds.length > 0 && (
              <div className="inline-flex shrink-0 self-start rounded-[8px] border border-[#E0E0E0] bg-[#F5F7F5] p-0.5">
                {([[null, "Test + control"], ["TEST", "Test group"], ["CONTROL", "Control group"]] as const).map(([g, label]) => (
                  <button key={label} type="button" onClick={() => setCampaignGroup(g)}
                    className={`rounded-[6px] px-2.5 py-1 text-[11.5px] font-semibold ${campaignGroup === g ? "bg-white text-[#1A1C1A] shadow-sm" : "text-[#9E9E9E]"}`}>{label}</button>
                ))}
              </div>
            )}
          </div>
          {campaignIds.length > 0 && <div className="mt-1 text-[11px] text-[#9E9E9E]">Only farmers enrolled in the picked campaign(s). Test = the group officers contact; Control = held back for comparison.</div>}
        </div>
      )}

      {data && (data.cropOpts.length > 0 || crops.length > 0) && (
        <div className="mb-3">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase text-[#9E9E9E]">
            <span>Crop</span>
            {crops.length > 0 && <button type="button" onClick={() => setCrops([])} className="text-[10.5px] normal-case text-[#C62828]">clear</button>}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
            <div className="min-w-0 flex-1">
              <ClusterMultiSelect<string> options={data.cropOpts} value={crops} onChange={setCrops} compact noun="crops"
                emptyLabel={`All crops (${n(data.cropOpts.length)})`} allLabel={`All ${n(data.cropOpts.length)} crops selected`} />
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-1.5 self-start pt-0.5">
              <span className="text-[11px] text-[#9E9E9E]">From:</span>
              {CROP_MATCH_SOURCES.map((k) => {
                const on = cropSources.includes(k);
                const t = CROP_SOURCE_TINT[k];
                return (
                  <button key={k} type="button" aria-pressed={on}
                    onClick={() => setCropSources((cur) => (on ? (cur.length > 1 ? cur.filter((x) => x !== k) : cur) : [...cur, k]))}
                    className="rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
                    style={on ? { background: t.bg, color: t.color, borderColor: t.ring } : { background: "#fff", color: "#9E9E9E", borderColor: "#E0E0E0" }}>
                    {on ? "✓ " : ""}{CROP_MATCH_LABEL[k]}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="mt-1 text-[11px] text-[#9E9E9E]">Bought = crops on their bills · Seen on visit = crops the officer recorded · Store region = crops set for their store in Settings.</div>
        </div>
      )}

      {data && data.locItems.length > 0 && (
        <LocationFilterBar items={data.locItems} value={loc} onChange={setLoc} className="mb-4" />
      )}

      {!data ? (
        <div className="py-6 text-center text-[12.5px] text-[#9E9E9E]">{loading ? "Loading…" : "Not available for your role."}</div>
      ) : (
        <div className={loading ? "opacity-50 transition-opacity" : ""}>
          {k && k.added === 0 ? (
            <div className="rounded-[10px] bg-[#FAFBFA] px-3 py-6 text-center text-[12.5px] text-[#9E9E9E]">No farmers match these filters.</div>
          ) : k && (
            <>
              <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {([
                  [fieldOnly ? "Farmers added" : "Farmers", n(k.added), "#1A1C1A", fieldOnly ? "Through the New Visit form" : campaignIds.length ? "In the picked campaign(s)" : "Matching the filters"],
                  [fieldOnly ? "Bought after being added" : "Bought", n(k.bought), "#2E7D32", `${pct(k.bought, k.added)} of farmers`],
                  ["Bills", n(k.bills), "#1A1C1A", k.bills ? `Avg ${inr(k.value / k.bills)} per bill` : "—"],
                  ["Purchase value", inr(k.value), "#1565C0", "Including GST"],
                  ["Got a discount", n(k.discFarmers), "#6A1B9A", `${pct(k.discFarmers, k.bought)} of buyers`],
                  ["Bills with a discount", n(k.discBills), "#1A1C1A", `${pct(k.discBills, k.bills)} of bills`],
                  ["Discount given", inr(k.discount), "#6A1B9A", k.discBills ? `Avg ${inr(k.discount / k.discBills)} per discounted bill` : "—"],
                  ...(fieldOnly ? [["Already buying before", n(k.earlier), "#546E7A", "Bought before being added — earlier bills not counted"] as const] : []),
                ] as const).map(([l, v, c, sub]) => (
                  <div key={l} className="rounded-[10px] border border-[#EEF0EE] bg-[#FAFBFA] px-3 py-2">
                    <div className="text-[10px] font-bold uppercase tracking-[0.3px] text-[#9E9E9E]">{l}</div>
                    <div className="text-[17px] font-bold tabular-nums" style={{ color: c }}>{v}</div>
                    <div className="text-[10.5px] text-[#9E9E9E]">{sub}</div>
                  </div>
                ))}
              </div>

              {/* Breakdown by region / store */}
              <div className="mb-5">
                <div className="mb-1.5 flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-[0.4px] text-[#9E9E9E]">By {groupBy}</span>
                  <div className="ml-auto inline-flex rounded-[8px] border border-[#E0E0E0] bg-[#F5F7F5] p-0.5">
                    {(["region", "store"] as const).map((g) => (
                      <button key={g} type="button" onClick={() => setGroupBy(g)}
                        className={`rounded-[6px] px-2 py-0.5 text-[11px] font-semibold capitalize ${groupBy === g ? "bg-white text-[#1A1C1A] shadow-sm" : "text-[#9E9E9E]"}`}>{g}</button>
                    ))}
                  </div>
                </div>
                <div className="max-h-[300px] overflow-auto rounded-[10px] border border-[#EEE]">
                  <table className="w-full min-w-[720px] text-left text-[12px]">
                    <thead className="sticky top-0 z-[1] bg-[#F7F8F7] text-[10.5px] uppercase tracking-[0.3px] text-[#757575]">
                      <tr>
                        <th className="px-3 py-2 capitalize">{groupBy}</th><th className="px-3 py-2 text-right">Added</th><th className="px-3 py-2 text-right">Bought</th>
                        <th className="px-3 py-2 text-right">% bought</th><th className="px-3 py-2 text-right">Bills</th><th className="px-3 py-2 text-right">Value</th>
                        <th className="px-3 py-2 text-right">Got discount</th><th className="px-3 py-2 text-right">Discount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {groups.map((g) => (
                        <tr key={g.label} className="border-t border-[#F3F3F3]">
                          <td className="px-3 py-1.5 font-semibold text-[#1A1C1A]">{g.label}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{n(g.added)}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{g.bought ? n(g.bought) : "—"}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums text-[#616161]">{pct(g.bought, g.added)}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{g.bills ? n(g.bills) : "—"}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{g.value ? inr(g.value) : "—"}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{g.discFarmers ? n(g.discFarmers) : "—"}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{g.discount ? inr(g.discount) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Farmer list */}
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-[8px] border border-[#E0E0E0] bg-[#F5F7F5] p-0.5">
                  {TABS.map(([key, label, count]) => (
                    <button key={key} type="button" onClick={() => { setTab(key); setOpen(null); }}
                      className={`rounded-[6px] px-2.5 py-0.5 text-[11.5px] font-semibold ${tab === key ? "bg-white text-[#1A1C1A] shadow-sm" : "text-[#9E9E9E]"}`}>{label} ({n(count)})</button>
                  ))}
                </div>
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, mobile, village, store, coupon…"
                  className="ml-auto w-full rounded-[8px] border border-[#E0E0E0] px-2.5 py-1 text-[12px] sm:w-[280px]" />
              </div>
              <div className="max-h-[480px] overflow-auto rounded-[10px] border border-[#EEE]">
                <table className="w-full min-w-[1040px] text-left text-[12px]">
                  <thead className="sticky top-0 z-[1] bg-[#F7F8F7] text-[10.5px] uppercase tracking-[0.3px] text-[#757575]">
                    <tr>
                      <th className="px-3 py-2">Farmer</th><th className="px-3 py-2">Village · District</th><th className="px-3 py-2">Store · Region</th>
                      <th className="px-3 py-2">Added</th><th className="px-3 py-2 text-right">Bills</th><th className="px-3 py-2 text-right">Value</th>
                      <th className="px-3 py-2">First → last purchase</th><th className="px-3 py-2 text-right">Discount bills</th><th className="px-3 py-2 text-right">Discount</th><th className="px-3 py-2">Coupons</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.slice(0, 1000).map((f) => {
                      const isOpen = open === f.id;
                      const ls = lines[f.id];
                      return (
                        <Fragment key={f.id}>
                          <tr onClick={() => toggle(f)} className={`cursor-pointer border-t border-[#F3F3F3] align-top hover:bg-[#FAFBFA] ${isOpen ? "bg-[#F5F9F5]" : ""}`}>
                            <td className="px-3 py-1.5">
                              <span className="mr-1 inline-block w-3 text-[10px] text-[#9E9E9E]">{f.bills > 0 ? (isOpen ? "▾" : "▸") : ""}</span>
                              <a href={`/farmers/${f.id}`} onClick={(e) => e.stopPropagation()} className="font-semibold text-[#1A1C1A] hover:underline">{f.name}</a>
                              <div className="pl-4 text-[10.5px] text-[#9E9E9E]">{f.mobile ? <CallLink source="ANALYTICS" phone={f.mobile} farmerId={f.id} stopPropagation className="text-[#0D47A1] hover:underline">{f.mobile}</CallLink> : "—"}</div>
                            </td>
                            <td className="px-3 py-1.5 text-[#424242]">{f.village ?? "—"}<div className="text-[10.5px] text-[#9E9E9E]">{f.district ?? "—"}</div></td>
                            <td className="px-3 py-1.5 text-[#424242]">{f.store ?? "—"}<div className="text-[10.5px] text-[#9E9E9E]">{f.region ?? "—"}</div></td>
                            <td className="px-3 py-1.5 text-[#424242]">{day(f.addedOn)}{f.addedBy && <div className="text-[10.5px] text-[#9E9E9E]">by {f.addedBy}</div>}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums">{f.bills || "—"}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums">{f.value ? inr(f.value) : "—"}</td>
                            <td className="px-3 py-1.5 tabular-nums text-[#424242]">
                              {f.firstBuy ? (f.firstBuy === f.lastBuy ? day(f.firstBuy) : `${day(f.firstBuy)} → ${day(f.lastBuy)}`) : "—"}
                              {f.earlierBills > 0 && <div className="text-[10.5px] text-[#B26A00]" title="Bills dated before the farmer was added aren't counted">Bought {f.earlierBills} bill(s) before being added</div>}
                            </td>
                            <td className="px-3 py-1.5 text-right tabular-nums">{f.discBills || "—"}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums font-semibold text-[#6A1B9A]">{f.discount ? inr(f.discount) : "—"}</td>
                            <td className="max-w-[160px] px-3 py-1.5 text-[11px] text-[#616161]"><div className="truncate" title={f.coupons}>{f.coupons || "—"}</div></td>
                          </tr>
                          {isOpen && f.bills > 0 && (
                            <tr className="bg-[#F5F9F5]">
                              <td colSpan={10} className="px-3 pb-3 pt-0">
                                {ls === "loading" || !ls ? <div className="py-2 text-[11.5px] text-[#9E9E9E]">Loading purchases…</div> : ls.length === 0 ? (
                                  <div className="py-2 text-[11.5px] text-[#9E9E9E]">No purchase lines found.</div>
                                ) : (
                                  <table className="w-full rounded-[8px] bg-white text-[11.5px]">
                                    <thead className="text-[10px] uppercase tracking-[0.3px] text-[#9E9E9E]">
                                      <tr><th className="px-2 py-1 text-left">Date</th><th className="px-2 py-1 text-left">Bill</th><th className="px-2 py-1 text-left">Item</th><th className="px-2 py-1 text-left">Store</th>
                                        <th className="px-2 py-1 text-right">Qty</th><th className="px-2 py-1 text-right">Value</th><th className="px-2 py-1 text-right">Discount</th><th className="px-2 py-1 text-left">Coupon</th></tr>
                                    </thead>
                                    <tbody>
                                      {ls.map((l, i) => (
                                        <tr key={i} className="border-t border-[#F3F3F3]">
                                          <td className="px-2 py-1 tabular-nums">{day(l.date)}</td>
                                          <td className="px-2 py-1 text-[#616161]">{l.orderNo}</td>
                                          <td className="px-2 py-1">{l.item}{l.category && <span className="text-[10.5px] text-[#9E9E9E]"> · {l.category}</span>}</td>
                                          <td className="px-2 py-1 text-[#616161]">{l.store ?? "—"}</td>
                                          <td className="px-2 py-1 text-right tabular-nums">{n(l.qty)}{l.uom ? ` ${l.uom}` : ""}</td>
                                          <td className="px-2 py-1 text-right tabular-nums">{inr(l.value)}</td>
                                          <td className="px-2 py-1 text-right tabular-nums text-[#6A1B9A]">{l.discount ? inr(l.discount) : "—"}</td>
                                          <td className="px-2 py-1 text-[#616161]">{l.coupon ?? "—"}</td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                )}
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                    {list.length === 0 && <tr><td colSpan={10} className="px-3 py-6 text-center text-[#9E9E9E]">No farmers match.</td></tr>}
                  </tbody>
                </table>
              </div>
              {list.length > 1000 && <div className="mt-1 text-[11px] text-[#9E9E9E]">Showing the first 1,000 — narrow the dates, location or search.</div>}
              {tab === "none" && data.notBoughtTotal > data.notBought.length && (
                <div className="mt-1 text-[11px] text-[#9E9E9E]">The {n(data.notBought.length)} most recently added of {n(data.notBoughtTotal)} are listed{canExport ? " — the Excel has everyone" : ""}.</div>
              )}
              <div className="mt-1 text-[11px] text-[#9E9E9E]">Click a farmer who bought to see their bills.</div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
