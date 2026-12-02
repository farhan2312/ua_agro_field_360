/**
 * ZapSMS click-to-call client (server-only) — call.zapsms.in "ClickCallReq".
 *
 * How click-to-call works: the gateway first rings the A-party (the logged-in officer's own mobile).
 * When the officer picks up, it dials the B-party (the farmer) and bridges the two — so the farmer sees
 * the company's calling number, not the officer's personal one.
 *
 * Config is env-only (never in code):
 *   ZAPCALL_USER  — account user name (uname)        [required]
 *   ZAPCALL_PASS  — account password (pass)          [required]
 *   ZAPCALL_URL   — endpoint override                [optional — defaults below]
 *   ZAPCALL_CLI   — the number the officer sees ringing [optional — default +91 120 515 4396]
 * Call details + recordings are kept on the call.zapsms.in panel.
 */

export const ZAPCALL_CLI = (process.env.ZAPCALL_CLI ?? "").trim() || "+91 120 515 4396";

const URL_DEFAULT = "http://call.zapsms.in/Api/ClickCallReq.aspx";

export function zapCallConfig(): { user: string; pass: string; url: string; ready: boolean } {
  const user = (process.env.ZAPCALL_USER ?? "").trim();
  const pass = (process.env.ZAPCALL_PASS ?? "").trim();
  const url = (process.env.ZAPCALL_URL ?? URL_DEFAULT).trim() || URL_DEFAULT;
  return { user, pass, url, ready: !!user && !!pass };
}

/** Bare 10-digit Indian mobile (starts 6–9), or null. */
export function mobile10(s: string | null | undefined): string | null {
  let d = (s ?? "").replace(/\D/g, "");
  if (d.length > 10) d = d.slice(-10);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

export interface ClickCallResult { ok: boolean; reqId: string; raw: string; error?: string }

/** Ask the gateway to ring `aparty` (officer) and connect them to `bparty` (farmer). Never throws. */
export async function zapClickCall(aparty: string, bparty: string): Promise<ClickCallResult> {
  const cfg = zapCallConfig();
  // Our own reference for the request — digits only (the API's format for reqid isn't documented).
  const reqId = `${Date.now()}${Math.floor(Math.random() * 1000).toString().padStart(3, "0")}`;
  if (!cfg.ready) return { ok: false, reqId, raw: "", error: "Click-to-call is not configured (ZAPCALL_USER / ZAPCALL_PASS)." };
  const q = new URLSearchParams({ uname: cfg.user, pass: cfg.pass, reqid: reqId, aparty, bparty });
  try {
    const res = await fetch(`${cfg.url}?${q.toString()}`, { method: "GET", cache: "no-store", signal: AbortSignal.timeout(15_000) });
    const raw = (await res.text()).trim().slice(0, 400);
    // No public spec for the reply — treat a 2xx without an error-sounding body as accepted, and log it raw.
    const bad = /(error|fail|invalid|denied|insufficient|wrong|unauthori[sz]ed|not\s+allowed|expired|blocked)/i.test(raw);
    if (!res.ok || bad) return { ok: false, reqId, raw, error: raw || `Gateway returned HTTP ${res.status}.` };
    return { ok: true, reqId, raw };
  } catch (e) {
    return { ok: false, reqId, raw: "", error: e instanceof Error && e.name === "TimeoutError" ? "The calling gateway didn't respond in time." : "Couldn't reach the calling gateway." };
  }
}
