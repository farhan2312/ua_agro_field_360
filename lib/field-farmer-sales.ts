import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { shortStoreName } from "@/lib/store-utils";
import { locMatcher, locVal, sanitizeLoc, type LocItem } from "@/lib/campaign-location";
import { cropLabel } from "@/lib/crops";
import { CROP_MATCH_SOURCES, type CropMatchSource } from "@/lib/crop-sources";

/* Field360-added farmers — farmers an agri officer created through the New Visit form (code FARM-NV-*),
   i.e. who were NOT already in the sales data — and what they bought / what discount they got AFTER being
   added. Purchases = REAL sale lines dated on or after the IST day the farmer was added (earlier bills are
   reported separately, not counted). Discount = a bill line with an ERP discount (₹) or an invoice coupon.
   Filters: date added (IST, from → to), optionally also bounding the purchases, plus the campaign
   Region → Store → Village filter. Server-only; the scoped wrappers live in app/actions/field-farmer-sales.ts. */

const IST_MS = 330 * 60_000;
const YMD = /^\d{4}-\d{2}-\d{2}$/;

export interface FfOpts {
  from?: string;          // date added, IST "YYYY-MM-DD" (inclusive)
  to?: string;            // date added, IST "YYYY-MM-DD" (inclusive)
  purchasesInRange?: boolean; // also count only purchases dated within from → to
  loc?: unknown;          // LocFilter (sanitised server-side)
  campaignIds?: number[]; // only farmers enrolled in any of these campaigns
  campaignGroup?: "TEST" | "CONTROL" | null; // …and only in that group (null = both)
  fieldOnly?: boolean;    // true = only farmers added through the New Visit form; default = all farmers
  crops?: string[];       // farmers growing any of these crops…
  cropSources?: CropMatchSource[]; // …per these sources (Bought / Seen on visit / Store region); default Bought + Visit
}

export interface FfCropOpt { id: string; name: string; count: number }
export const FF_DEFAULT_CROP_SOURCES: CropMatchSource[] = ["sales", "visit"];

export interface FfCampaignOpt { id: number; name: string; count: number }

export interface FfFarmer {
  id: number; code: string; name: string; mobile: string | null;
  village: string | null; district: string | null; region: string | null; store: string | null; storeCode: string | null;
  addedOn: string; addedBy: string;
  bills: number; items: number; value: number; firstBuy: string | null; lastBuy: string | null;
  discBills: number; discount: number; coupons: string; earlierBills: number;
}
export interface FfGroup { label: string; added: number; bought: number; discFarmers: number; bills: number; value: number; discount: number }
export interface FfKpis { added: number; bought: number; bills: number; value: number; discFarmers: number; discBills: number; discount: number; earlier: number }
export interface FfData {
  kpis: FfKpis;
  byRegion: FfGroup[]; byStore: FfGroup[];
  buyers: FfFarmer[];      // top 3,000 farmers who bought (value desc)
  discounted: FfFarmer[];  // top 3,000 who got a discount
  notBought: FfFarmer[];   // first 1,000 who haven't bought yet (newest first)
  notBoughtTotal: number;
  locItems: LocItem[];     // filter options — every farmer in the date range + campaign filter, before the location filter
  campaignOpts: FfCampaignOpt[]; // campaigns with field-added farmers in the date range (count = those farmers)
  cropOpts: FfCropOpt[];         // crops of field-added farmers in the date range + campaign filter, per the picked sources
  firstAdded: string | null;
}

export interface FfLine { date: string; orderNo: string; item: string; category: string | null; qty: number; uom: string | null; value: number; discount: number; coupon: string | null; store: string | null }

const istStart = (ymd: string) => new Date(new Date(`${ymd}T00:00:00Z`).getTime() - IST_MS);
const dayAfter = (ymd: string) => new Date(new Date(`${ymd}T00:00:00Z`).getTime() + 864e5).toISOString().slice(0, 10);

export function windows(o: FfOpts) {
  const from = o.from && YMD.test(o.from) ? o.from : null;
  const to = o.to && YMD.test(o.to) ? o.to : null;
  const fieldOnly = !!o.fieldOnly;
  const bounds = Prisma.sql`${from ? Prisma.sql`AND l."soldAt" >= ${new Date(`${from}T00:00:00Z`)}` : Prisma.empty} ${to ? Prisma.sql`AND l."soldAt" < ${new Date(`${dayAfter(to)}T00:00:00Z`)}` : Prisma.empty}`;
  // Field-visit mode: dates = when the farmer was added; purchases count from that day (optionally only within the dates).
  // All-farmers mode: dates = purchase dates; every bill counts (an ERP farmer's "added" date is just their first import).
  const addedBounds = Prisma.sql`${from ? Prisma.sql`AND f."createdAt" >= ${istStart(from)}` : Prisma.empty} ${to ? Prisma.sql`AND f."createdAt" < ${istStart(dayAfter(to))}` : Prisma.empty}`;
  const added = fieldOnly ? addedBounds : Prisma.empty;
  // sale lines carry the sale DAY (00:00Z), so day bounds compare as dates
  const sold = !fieldOnly || o.purchasesInRange ? bounds : Prisma.empty;
  const afterLn = fieldOnly ? Prisma.sql`(l."soldAt" >= fm.added_day)` : Prisma.sql`TRUE`;
  const afterLine = fieldOnly ? Prisma.sql`AND l."soldAt" >= (f."createdAt" + interval '330 minutes')::date` : Prisma.empty;
  const ids = Array.isArray(o.campaignIds) ? [...new Set(o.campaignIds.filter((x) => Number.isInteger(x)))].slice(0, 500) : [];
  const grp = o.campaignGroup === "TEST" || o.campaignGroup === "CONTROL" ? o.campaignGroup : null;
  const grpSql = grp ? Prisma.sql`AND cm."group" = ${grp}` : Prisma.empty;
  const campaign = ids.length
    ? Prisma.sql`AND EXISTS (SELECT 1 FROM "CampaignMember" cm WHERE cm."farmerId" = f.id AND cm."campaignId" = ANY(${ids}) ${grpSql})`
    : Prisma.empty;
  const crops = Array.isArray(o.crops) ? [...new Set(o.crops.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length < 60))].slice(0, 100) : [];
  const srcIn = Array.isArray(o.cropSources) ? o.cropSources.filter((x) => CROP_MATCH_SOURCES.includes(x)) : [];
  const cropSources = srcIn.length ? srcIn : FF_DEFAULT_CROP_SOURCES;
  // Farmer alias f, home Store alias s (LEFT JOIN) — store-region crops are inherited live from the store.
  const cropArr: Record<CropMatchSource, Prisma.Sql> = { sales: Prisma.sql`f."salesCropTags"`, visit: Prisma.sql`f."visitCropTags"`, store: Prisma.sql`COALESCE(s."cropTags", '{}'::text[])` };
  const crop = crops.length
    ? Prisma.sql`AND (${Prisma.join(cropSources.map((k) => Prisma.sql`${cropArr[k]} && ${crops}::text[]`), " OR ")})`
    : Prisma.empty;
  const cropUnion = Prisma.join(cropSources.map((k) => cropArr[k]), " || ");
  // Default = every farmer; the "Field visit only" switch limits to farmers added through New Visit (FARM-NV-*).
  const origin = o.fieldOnly ? Prisma.sql`AND f.code LIKE 'FARM-NV-%'` : Prisma.empty;
  return { from, to, fieldOnly, added, sold, afterLn, afterLine, campaign, origin, campaignIds: ids, campaignGroup: grp, grpSql, crop, crops, cropSources, cropUnion };
}

/** Crops grown by field-added farmers (scope + dates + campaign; not the crop filter itself), most farmers first. */
export async function cropOptions(scope: Prisma.Sql, o: FfOpts): Promise<FfCropOpt[]> {
  const w = windows(o);
  const rows = await prisma.$queryRaw<{ c: string; n: number }[]>(Prisma.sql`
    SELECT c, COUNT(DISTINCT f.id)::int n
    FROM "Farmer" f LEFT JOIN "Store" s ON s.id = f."storeId", LATERAL unnest(${w.cropUnion}) c
    WHERE f.source = 'REAL' AND c <> '' ${w.origin} ${w.added} ${w.campaign} ${scope}
    GROUP BY c ORDER BY n DESC, c`);
  return rows.map((r) => ({ id: r.c, name: cropLabel(r.c), count: Number(r.n) }));
}

/** Campaigns that field-added farmers (in scope + date range) are enrolled in, newest first. */
export async function campaignOptions(scope: Prisma.Sql, o: FfOpts): Promise<FfCampaignOpt[]> {
  const w = windows(o);
  const rows = await prisma.$queryRaw<{ id: number; name: string; status: string; n: number }[]>(Prisma.sql`
    SELECT c.id, c.name, c.status, COALESCE(x.n, 0)::int n
    FROM "Campaign" c LEFT JOIN (
      SELECT cm."campaignId" cid, COUNT(DISTINCT cm."farmerId")::int n
      FROM "CampaignMember" cm JOIN "Farmer" f ON f.id = cm."farmerId" LEFT JOIN "Store" s ON s.id = f."storeId"
      WHERE f.source = 'REAL' ${w.origin} ${w.added} ${w.crop} ${scope} ${w.grpSql}
      GROUP BY cm."campaignId"
    ) x ON x.cid = c.id
    ORDER BY c."startDate" DESC, c.id DESC`);
  return rows.map((r) => ({ id: r.id, name: `#${r.id} ${r.name}${r.status === "CLOSED" ? " (closed)" : r.status === "DRAFT" ? " (draft)" : ""}`, count: Number(r.n) }));
}

type Row = {
  id: number; code: string; name: string; mobile: string | null; village: string | null; district: string | null;
  added_day: string; store: string | null; scode: string | null; zone: string | null; added_by: string | null; added_by_code: string | null;
  bills: number; items: number; value: number; first_buy: string | null; last_buy: string | null;
  disc_bills: number; disc: number; coupons: string | null; earlier: number;
};

export async function loadFarmers(scope: Prisma.Sql, o: FfOpts): Promise<{ all: FfFarmer[]; filtered: FfFarmer[] }> {
  const w = windows(o);
  const rows = await prisma.$queryRaw<Row[]>(Prisma.sql`
    WITH fm AS (
      SELECT f.id, f.code, f.name, f.mobile, f.village, f.district, (f."createdAt" + interval '330 minutes')::date AS added_day,
             s.name AS store, s.code AS scode, s.zone
      FROM "Farmer" f LEFT JOIN "Store" s ON s.id = f."storeId"
      WHERE f.source = 'REAL' ${w.origin} ${w.added} ${w.campaign} ${w.crop} ${scope}
    ),
    ln AS (
      SELECT l."farmerId" AS fid, l."orderNo", l."soldAt", l."totalPrice", COALESCE(l.discount, 0) AS disc,
             NULLIF(NULLIF(TRIM(l."invoiceCouponCode"), ''), '0') AS coupon,
             ${w.afterLn} AS after
      FROM "SaleLine" l JOIN fm ON fm.id = l."farmerId"
      WHERE l.source = 'REAL' AND l."soldAt" IS NOT NULL
    ),
    agg AS (
      SELECT fid, COUNT(DISTINCT "orderNo")::int AS earlier
      FROM ln WHERE NOT after GROUP BY fid
    ),
    win AS (
      SELECT l.fid,
        COUNT(DISTINCT l."orderNo")::int AS bills, COUNT(*)::int AS items, COALESCE(SUM(l."totalPrice"), 0)::float AS value,
        to_char(MIN(l."soldAt"), 'YYYY-MM-DD') AS first_buy, to_char(MAX(l."soldAt"), 'YYYY-MM-DD') AS last_buy,
        COUNT(DISTINCT l."orderNo") FILTER (WHERE l.disc > 0 OR l.coupon IS NOT NULL)::int AS disc_bills,
        COALESCE(SUM(l.disc), 0)::float AS disc,
        string_agg(DISTINCT l.coupon, ', ') AS coupons
      FROM ln l WHERE l.after ${w.sold} GROUP BY l.fid
    ),
    fv AS (
      SELECT DISTINCT ON (v."farmerId") v."farmerId" AS fid, COALESCE(NULLIF(TRIM(v."recordedBy"), ''), NULLIF(TRIM(v."officerName"), '')) AS added_by, v."recordedByCode" AS added_by_code
      FROM "Visit" v JOIN fm ON fm.id = v."farmerId"
      ORDER BY v."farmerId", v."createdAt" ASC
    )
    SELECT fm.id, fm.code, fm.name, fm.mobile, fm.village, fm.district, to_char(fm.added_day, 'YYYY-MM-DD') AS added_day,
           fm.store, fm.scode, fm.zone, fv.added_by, fv.added_by_code,
           COALESCE(win.bills, 0) AS bills, COALESCE(win.items, 0) AS items, COALESCE(win.value, 0) AS value,
           win.first_buy, win.last_buy, COALESCE(win.disc_bills, 0) AS disc_bills, COALESCE(win.disc, 0) AS disc, win.coupons,
           COALESCE(agg.earlier, 0) AS earlier
    FROM fm LEFT JOIN win ON win.fid = fm.id LEFT JOIN agg ON agg.fid = fm.id LEFT JOIN fv ON fv.fid = fm.id`);

  const all: FfFarmer[] = rows.map((r) => ({
    id: r.id, code: r.code, name: r.name, mobile: r.mobile,
    village: locVal(r.village), district: locVal(r.district), region: locVal(r.zone),
    store: r.store ? locVal(shortStoreName(r.store) || r.store) : null, storeCode: r.scode,
    addedOn: r.added_day, addedBy: r.added_by ? `${r.added_by}${r.added_by_code ? ` (${r.added_by_code})` : ""}` : "",
    bills: Number(r.bills), items: Number(r.items), value: Math.round(Number(r.value)), firstBuy: r.first_buy, lastBuy: r.last_buy,
    discBills: Number(r.disc_bills), discount: Math.round(Number(r.disc)), coupons: r.coupons ?? "", earlierBills: Number(r.earlier),
  }));
  const match = locMatcher(sanitizeLoc(o.loc));
  return { all, filtered: all.filter(match) };
}

export function kpisOf(fs: FfFarmer[]): FfKpis {
  const k: FfKpis = { added: fs.length, bought: 0, bills: 0, value: 0, discFarmers: 0, discBills: 0, discount: 0, earlier: 0 };
  for (const f of fs) {
    if (f.bills > 0) k.bought++;
    if (f.discBills > 0) k.discFarmers++;
    if (f.earlierBills > 0) k.earlier++;
    k.bills += f.bills; k.value += f.value; k.discBills += f.discBills; k.discount += f.discount;
  }
  return k;
}

export function groupBy(fs: FfFarmer[], key: (f: FfFarmer) => string | null): FfGroup[] {
  const m = new Map<string, FfGroup>();
  for (const f of fs) {
    const label = key(f) || "Not set";
    const g = m.get(label) ?? m.set(label, { label, added: 0, bought: 0, discFarmers: 0, bills: 0, value: 0, discount: 0 }).get(label)!;
    g.added++; g.bills += f.bills; g.value += f.value; g.discount += f.discount;
    if (f.bills > 0) g.bought++;
    if (f.discBills > 0) g.discFarmers++;
  }
  return [...m.values()].sort((a, b) => (a.label === "Not set" ? 1 : b.label === "Not set" ? -1 : b.added - a.added));
}

export async function linesFor(farmerWhere: Prisma.Sql, w: ReturnType<typeof windows>): Promise<(FfLine & { fid: number })[]> {
  const rows = await prisma.$queryRaw<{ fid: number; d: string; ord: string; item: string; cat: string | null; qty: number; uom: string | null; total: number; disc: number; coupon: string | null; store: string | null }[]>(Prisma.sql`
    SELECT f.id AS fid, to_char(l."soldAt", 'YYYY-MM-DD') d, l."orderNo" ord, l."itemRaw" item, l."mainCategory" cat, l.qty, l.uom,
           l."totalPrice"::float total, COALESCE(l.discount, 0)::float disc, NULLIF(NULLIF(TRIM(l."invoiceCouponCode"), ''), '0') coupon, s.name store
    FROM "Farmer" f JOIN "SaleLine" l ON l."farmerId" = f.id LEFT JOIN "Store" s ON s.id = l."storeId"
    WHERE f.source = 'REAL' AND l.source = 'REAL' AND l."soldAt" IS NOT NULL
      ${w.afterLine} ${w.sold} ${farmerWhere}
    ORDER BY l."soldAt" DESC, l."orderNo", l.id`);
  return rows.map((r) => ({
    fid: r.fid, date: r.d, orderNo: r.ord, item: r.item, category: r.cat, qty: Number(r.qty), uom: r.uom,
    value: Math.round(Number(r.total) * 100) / 100, discount: Math.round(Number(r.disc) * 100) / 100, coupon: r.coupon,
    store: r.store ? shortStoreName(r.store) || r.store : null,
  }));
}

