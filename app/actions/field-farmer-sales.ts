"use server";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getScope } from "@/lib/scope";
import { locItemsOf, locSummary, sanitizeLoc } from "@/lib/campaign-location";
import { campaignOptions, cropOptions, groupBy, kpisOf, linesFor, loadFarmers, windows, type FfData, type FfLine, type FfOpts } from "@/lib/field-farmer-sales";
import { buildStyledWorkbookB64 } from "@/lib/xlsx-styled";
import { cropLabel } from "@/lib/crops";
import { CROP_MATCH_LABEL } from "@/lib/crop-sources";

/* Role-scoped wrappers around lib/field-farmer-sales.ts (Analytics → "Field360 farmers — purchases & discounts"). */

async function scopeSql(): Promise<Prisma.Sql | null> {
  const { role, storeId, managedStoreIds } = await getScope();
  if (role === "campaigner") return null;
  if (role === "officer") return storeId != null ? Prisma.sql`AND f."storeId" = ${storeId}` : null;
  if (role === "regional") return managedStoreIds?.length ? Prisma.sql`AND f."storeId" = ANY(${managedStoreIds})` : null;
  return Prisma.empty;
}

export async function getFieldFarmerSales(o: FfOpts = {}): Promise<FfData | null> {
  const scope = await scopeSql();
  if (!scope) return null;
  const [res, campaignOpts, cropOpts, first] = await Promise.all([
    loadFarmers(scope, o),
    campaignOptions(scope, o),
    cropOptions(scope, o),
    o.fieldOnly
      ? prisma.$queryRaw<{ d: string | null }[]>(Prisma.sql`
          SELECT to_char(MIN(f."createdAt" + interval '330 minutes'), 'YYYY-MM-DD') d FROM "Farmer" f
          WHERE f.source = 'REAL' AND f.code LIKE 'FARM-NV-%' ${scope}`)
      : prisma.$queryRaw<{ d: string | null }[]>(Prisma.sql`SELECT to_char(MIN(l."soldAt"), 'YYYY-MM-DD') d FROM "SaleLine" l WHERE l.source = 'REAL'`),
  ]);
  const fs = res.filtered;
  const buyers = fs.filter((f) => f.bills > 0).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  const rest = fs.filter((f) => f.bills === 0).sort((a, b) => (a.addedOn < b.addedOn ? 1 : a.addedOn > b.addedOn ? -1 : a.name.localeCompare(b.name)));
  return {
    kpis: kpisOf(fs),
    byRegion: groupBy(fs, (f) => f.region),
    byStore: groupBy(fs, (f) => f.store),
    buyers: buyers.slice(0, 3000), discounted: buyers.filter((f) => f.discBills > 0).slice(0, 3000), notBought: rest.slice(0, 1000), notBoughtTotal: rest.length,
    locItems: locItemsOf(res.all),
    campaignOpts, cropOpts,
    firstAdded: first[0]?.d ?? null,
  };
}

/** One farmer's purchases after being added (the row expander). Same scope + purchase window as the card. */
export async function getFieldFarmerPurchases(farmerId: number, o: FfOpts = {}): Promise<FfLine[]> {
  const scope = await scopeSql();
  if (!scope || !Number.isInteger(farmerId)) return [];
  const w = windows(o);
  return linesFor(Prisma.sql`AND f.id = ${farmerId} ${scope}`, w);
}

/** Excel: Summary + Farmers (everyone in the filter) + Purchases (every line counted). Sysadmin only. */
export async function exportFieldFarmerSalesXlsx(o: FfOpts = {}): Promise<{ ok: boolean; filename?: string; b64?: string; error?: string }> {
  const { role } = await getScope();
  if (role !== "sysadmin") return { ok: false, error: "Only the System Admin can download this." };
  const scope = await scopeSql();
  if (!scope) return { ok: false, error: "Nothing to export." };
  const res = await loadFarmers(scope, o);
  const fs = res.filtered;
  if (!fs.length) return { ok: false, error: "No farmers match these filters." };
  const w = windows(o);
  if (fs.length > 60000) return { ok: false, error: `That's ${fs.length.toLocaleString("en-IN")} farmers — too many for one Excel. Narrow it with dates, a campaign, crop or location, or switch to Field visit only.` };
  const k = kpisOf(fs);

  const ids = fs.filter((f) => f.bills > 0).map((f) => f.id);
  const lines = ids.length ? await linesFor(Prisma.sql`AND f.id = ANY(${ids})`, w) : [];
  if (lines.length > 250000) return { ok: false, error: `That's ${lines.length.toLocaleString("en-IN")} purchase lines — too many for one Excel. Narrow the dates or filters.` };
  const byId = new Map(fs.map((f) => [f.id, f]));

  const camps = w.campaignIds.length ? await prisma.campaign.findMany({ where: { id: { in: w.campaignIds } }, select: { id: true, name: true }, orderBy: { id: "asc" } }) : [];
  const grpTxt = w.campaignGroup === "TEST" ? "Test group only" : w.campaignGroup === "CONTROL" ? "Control group only" : "Test and control groups";
  const campTxt = camps.length ? camps.map((c) => `#${c.id} ${c.name}`).join(", ") : "All farmers (no campaign filter)";
  const datesTxt = w.from || w.to ? `${w.from ?? "the start"} to ${w.to ?? "today"}` : "All time";
  const pct = k.added ? Math.round((k.bought / k.added) * 1000) / 10 : 0;
  const summary = [
    ["Measure", "Value", "Remarks"],
    ["Farmers", w.fieldOnly ? "Field visit only" : "All farmers", w.fieldOnly ? "Only farmers an agri officer added through the New Visit form (not already in the sales data)." : "Every farmer, however they were added (ERP, Excel upload, New Visit form, migration)."],
    w.fieldOnly
      ? ["Date added (IST)", datesTxt, o.purchasesInRange ? "Purchases are also limited to these dates." : "Purchases counted from the day each farmer was added up to today."]
      : ["Purchase dates (IST)", datesTxt, "Bills dated within these dates."],
    ["Locations", locSummary(sanitizeLoc(o.loc)), "Region / Store = the farmer's home store; Village = the farmer's village."],
    ["Crops", w.crops.length ? w.crops.map(cropLabel).join(", ") : "All crops", w.crops.length ? `Farmers growing any of these — from: ${w.cropSources.map((k) => CROP_MATCH_LABEL[k]).join(", ")}.` : ""],
    ["Campaigns", campTxt, camps.length ? `Farmers enrolled in any of these campaigns — ${grpTxt.toLowerCase()}.` : ""],
    w.fieldOnly
      ? ["Farmers added in Field360 (New Visit form)", k.added, "Added by an agri officer through the New Visit form — not already in the sales data (farmer code starts FARM-NV-)."]
      : ["Farmers", k.added, "Every farmer matching the filters."],
    w.fieldOnly
      ? ["Farmers who bought after being added", k.bought, `${pct}% of farmers added. At least one bill dated on or after the day added.`]
      : ["Farmers who bought", k.bought, `${pct}% of farmers.`],
    ["Bills (purchases) made", k.bills, w.fieldOnly ? "Distinct bills after being added." : "Distinct bills."],
    ["Purchase value incl. GST (₹)", k.value, w.fieldOnly ? "Total bill value after being added." : "Total bill value."],
    ["Farmers who got a discount", k.discFarmers, "At least one bill with an ERP discount or coupon applied."],
    ["Bills with a discount", k.discBills, ""],
    ["Discount given (₹)", k.discount, "Rupee discount on those bills, from the ERP."],
    ...(w.fieldOnly ? [["Farmers who were already buying before being added", k.earlier, "Their earlier bills (before the date added) are not counted above."]] : []),
  ];
  const farmers = [
    ["Farmer code", "Farmer", "Mobile", "Village", "District", "Store", "Region", "Added on", "Added by (first visit)",
      "Bills after added (count)", "Items bought (sale lines)", "Purchase value incl. GST (₹)", "First purchase", "Last purchase",
      "Bills with discount (count)", "Discount received (₹)", "Coupon code(s)", "Remarks"],
    ...[...fs].sort((a, b) => b.value - a.value || (a.addedOn < b.addedOn ? 1 : -1)).map((f) => [
      f.code, f.name, f.mobile ?? "", f.village ?? "", f.district ?? "", f.store ?? "", f.region ?? "", f.addedOn, f.addedBy,
      f.bills, f.items, f.value, f.firstBuy ?? "", f.lastBuy ?? "", f.discBills, f.discount, f.coupons,
      w.fieldOnly && f.earlierBills ? `Already bought ${f.earlierBills} bill(s) before being added — not counted` : "",
    ]),
  ];
  const purchases = [
    ["Date", "Order no", "Farmer code", "Farmer", "Mobile", "Bought at (store)", "Item", "Category", "Qty", "UOM", "Line value incl. GST (₹)", "Discount (₹)", "Coupon code"],
    ...lines.map((l) => { const f = byId.get(l.fid); return [l.date, l.orderNo, f?.code ?? "", f?.name ?? "", f?.mobile ?? "", l.store ?? "", l.item, l.category ?? "", l.qty, l.uom ?? "", l.value, l.discount, l.coupon ?? ""]; }),
  ];
  const b64 = await buildStyledWorkbookB64([
    { name: "Summary", rows: summary, numFmt: { 1: "#,##0" }, wrapCols: [2] },
    { name: "Farmers", rows: farmers, numFmt: { 9: "#,##0", 10: "#,##0", 11: "#,##0", 14: "#,##0", 15: "#,##0" }, wrapCols: [17], wrapHeaders: true },
    { name: "Purchases", rows: purchases, numFmt: { 8: "#,##0.##", 10: "#,##0.00", 11: "#,##0.00" }, wrapHeaders: true },
  ]);
  const stamp = w.from || w.to ? `${w.from ?? "start"}_to_${w.to ?? "today"}` : "all_time";
  return { ok: true, filename: `${w.fieldOnly ? "Field360_visit_farmers" : "Farmers"}_purchases_discounts_${stamp}.xlsx`, b64 };
}
