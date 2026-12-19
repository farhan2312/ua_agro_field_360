import { notFound } from "next/navigation";
import { getRole } from "@/lib/session";
import { getCallLogOptions } from "@/app/actions/call-logs";
import { CallLogsScreen } from "@/components/call-logs/CallLogsScreen";

export const dynamic = "force-dynamic";

export default async function CallLogsPage() {
  // System + Central admins only: enforced at the route, not just the nav link.
  const role = await getRole();
  if (role !== "sysadmin" && role !== "central") notFound();
  const options = await getCallLogOptions();
  if (!options) notFound();
  return <CallLogsScreen options={options} />;
}
