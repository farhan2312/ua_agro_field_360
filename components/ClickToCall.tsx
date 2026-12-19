"use client";

import { useState, type ReactNode, type MouseEvent } from "react";
import { startClickCall } from "@/app/actions/click-call";
import { showCallNotice } from "@/components/CallNotes";
import type { CallSource } from "@/lib/call-sources";

/**
 * A phone number / Call button that dials through the ZapSMS click-to-call gateway: the system rings the
 * user's own mobile first and connects them to the farmer when they answer. If click-to-call isn't usable
 * (not configured, or the user has no mobile on their profile) it falls back to the phone's own dialer
 * (tel: link), so tapping a number always does something. Every call is saved to the Call Log with its
 * `source` page, and a notes popup (remarks + follow-up) opens afterwards — see CallNotesHost.
 */
export function CallLink({ phone, source, farmerId, campaignId, memberId, actionId, visitId, className, title, children, stopPropagation }: {
  phone: string | null | undefined; source: CallSource;
  farmerId?: number | null; campaignId?: number | null; memberId?: number | null; actionId?: number | null; visitId?: number | null;
  className?: string; title?: string; children: ReactNode; stopPropagation?: boolean;
}) {
  const digits = (phone ?? "").replace(/\D/g, "");
  // Indian numbers dial as +91XXXXXXXXXX; anything else keeps its own country code for the dialer fallback.
  const india = /^(?:0091|91|0)?([6-9]\d{9})$/.exec(digits);
  const tel = india ? `tel:+91${india[1]}` : digits.length >= 8 ? `tel:+${digits.replace(/^00/, "")}` : null;
  const [busy, setBusy] = useState(false);

  if (!tel) return <span className={className}>{children}</span>;

  const onClick = async (e: MouseEvent) => {
    e.preventDefault();
    if (stopPropagation) e.stopPropagation();
    if (busy) return;
    setBusy(true);
    showCallNotice({ ok: true, text: "Placing the call…" });
    try {
      // Send the number exactly as stored — the server decides whether it's a usable Indian mobile.
      const r = await startClickCall({ phone: phone ?? "", source, farmerId, campaignId, memberId, actionId, visitId });
      showCallNotice({ ok: r.ok || !!r.fallback, text: r.message, callId: r.callId, farmerName: r.farmerName, mobile: india?.[1] });
      if (r.fallback) window.location.href = tel;
    } catch {
      showCallNotice({ ok: false, text: "Couldn't place the call — opening your phone's dialer." });
      window.location.href = tel;
    } finally {
      setBusy(false);
    }
  };

  return (
    <a href={tel} onClick={onClick} className={`${className ?? ""} ${busy ? "pointer-events-none opacity-60" : ""}`}
      title={title ?? "Click to call — your phone rings first, then the farmer is connected"} aria-busy={busy}>
      {children}
    </a>
  );
}
