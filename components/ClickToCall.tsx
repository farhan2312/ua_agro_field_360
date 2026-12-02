"use client";

import { useEffect, useState, type ReactNode, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { startClickCall } from "@/app/actions/click-call";

/**
 * A phone number / Call button that dials through the ZapSMS click-to-call gateway: the system rings the
 * user's own mobile first and connects them to the farmer when they answer. If click-to-call isn't usable
 * (not configured, or the user has no mobile on their profile) it falls back to the phone's own dialer
 * (tel: link), so tapping a number always does something.
 */
export function CallLink({ phone, farmerId, campaignId, memberId, className, title, children, stopPropagation }: {
  phone: string | null | undefined; farmerId?: number | null; campaignId?: number | null; memberId?: number | null;
  className?: string; title?: string; children: ReactNode; stopPropagation?: boolean;
}) {
  const d10 = (phone ?? "").replace(/\D/g, "").slice(-10);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.ok ? 8000 : 10000);
    return () => clearTimeout(t);
  }, [toast]);

  if (d10.length !== 10) return <span className={className}>{children}</span>;

  const onClick = async (e: MouseEvent) => {
    e.preventDefault();
    if (stopPropagation) e.stopPropagation();
    if (busy) return;
    setBusy(true);
    setToast({ ok: true, text: "Placing the call…" });
    try {
      const r = await startClickCall({ phone: d10, farmerId, campaignId, memberId });
      if (r.fallback) {
        setToast({ ok: false, text: r.message });
        window.location.href = `tel:+91${d10}`;
      } else setToast({ ok: r.ok, text: r.message });
    } catch {
      setToast({ ok: false, text: "Couldn't place the call — opening your phone's dialer." });
      window.location.href = `tel:+91${d10}`;
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <a href={`tel:+91${d10}`} onClick={onClick} className={`${className ?? ""} ${busy ? "pointer-events-none opacity-60" : ""}`}
        title={title ?? "Click to call — your phone rings first, then the farmer is connected"} aria-busy={busy}>
        {children}
      </a>
      {toast && typeof document !== "undefined" && createPortal(
        <div role="status" className="fixed inset-x-0 bottom-5 z-[1000] flex justify-center px-4" onClick={(e) => e.stopPropagation()}>
          <div className={`flex max-w-[460px] items-start gap-2 rounded-[12px] px-4 py-3 text-[13px] font-medium text-white shadow-lg ${toast.ok ? "bg-[#1B5E20]" : "bg-[#B71C1C]"}`}>
            <span>{toast.ok ? "📞" : "⚠️"}</span>
            <span className="flex-1">{toast.text}</span>
            <button type="button" onClick={() => setToast(null)} className="ml-2 text-white/70 hover:text-white" aria-label="Dismiss">✕</button>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
