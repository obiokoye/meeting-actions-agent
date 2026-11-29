import { resolveConfig } from "@/lib/providers";
import { SAMPLES } from "@/lib/samples";
import MeetingApp from "./MeetingApp";

export const dynamic = "force-dynamic";

export default function Page() {
  const config = resolveConfig();
  return <MeetingApp demo={config.mode === "demo"} provider={config.provider} model={config.model} samples={SAMPLES} />;
}
