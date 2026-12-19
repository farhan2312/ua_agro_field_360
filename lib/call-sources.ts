/** Call Log vocabulary — client-safe (no Prisma). */

export type CallSource = "CAMPAIGN" | "FARMER_PROFILE" | "FIELD_VISIT" | "ACTION_REGISTRY" | "ANALYTICS" | "LEGACY";
export const CALL_SOURCES: CallSource[] = ["CAMPAIGN", "FARMER_PROFILE", "FIELD_VISIT", "ACTION_REGISTRY", "ANALYTICS", "LEGACY"];
export const CALL_SOURCE_LABEL: Record<CallSource, string> = {
  CAMPAIGN: "Campaign",
  FARMER_PROFILE: "Farmer Profile",
  FIELD_VISIT: "Field Visit",
  ACTION_REGISTRY: "Action Registry",
  ANALYTICS: "Analytics",
  LEGACY: "Earlier (source not recorded)",
};
export const CALL_SOURCE_COLOR: Record<CallSource, string> = {
  CAMPAIGN: "#1565C0", FARMER_PROFILE: "#2E7D32", FIELD_VISIT: "#EF6C00", ACTION_REGISTRY: "#6A1B9A", ANALYTICS: "#00838F", LEGACY: "#9E9E9E",
};

export type CallStatus = "ACCEPTED" | "FAILED" | "DIALER";
export const CALL_STATUS_LABEL: Record<CallStatus, string> = {
  ACCEPTED: "Placed (click-to-call)",
  FAILED: "Failed",
  DIALER: "Phone dialer",
};

export type FollowUp = "NONE" | "CALL_AGAIN" | "VISIT" | "OTHER";
export const FOLLOW_UPS: FollowUp[] = ["NONE", "CALL_AGAIN", "VISIT", "OTHER"];
export const FOLLOW_UP_LABEL: Record<FollowUp, string> = {
  NONE: "No follow-up",
  CALL_AGAIN: "Call again",
  VISIT: "Visit the farmer",
  OTHER: "Other",
};
/** Action Registry reason used for the task a follow-up date creates. */
export const FOLLOW_UP_REASON: Record<FollowUp, string> = {
  NONE: "Follow-up",
  CALL_AGAIN: "Call back (from a call)",
  VISIT: "Field visit (from a call)",
  OTHER: "Follow-up (from a call)",
};

export function sourceLabel(s: string): string {
  return CALL_SOURCE_LABEL[s as CallSource] ?? s;
}
export function statusLabel(s: string): string {
  return CALL_STATUS_LABEL[s as CallStatus] ?? s;
}
export function followUpLabel(s: string | null | undefined): string {
  return s ? FOLLOW_UP_LABEL[s as FollowUp] ?? s : "";
}
