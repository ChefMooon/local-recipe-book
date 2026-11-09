import { app } from "electron";
import changelogText from "../../../CHANGELOG.md?raw";
import { getSetting, setSetting } from "../settings/store";
import type { WhatsNewPayload } from "../../shared/ipc";
import { decideWhatsNew, buildWhatsNewPayload } from "./release-notes";
import { isUpdatesSupported } from "./support";
import { getActiveUpdateSimulation } from "./simulation";

export function getWhatsNew(): WhatsNewPayload | null {
  if (!isUpdatesSupported()) return null;

  const running = app.getVersion();
  const simulation = getActiveUpdateSimulation();
  const simulatedLastSeen = simulation?.lastSeen ?? null;
  const stored = simulatedLastSeen ?? getSetting("updates_last_seen_version");
  const decision = decideWhatsNew({ running, stored });

  if (decision === "seed") {
    if (!simulatedLastSeen) {
      setSetting("updates_last_seen_version", running);
    }
    return null;
  }
  if (decision === "none") return null;

  const payload = buildWhatsNewPayload(changelogText, running);
  if (!payload) {
    console.warn(`[updates] no valid CHANGELOG.md entry found for ${running}`);
    return null;
  }
  return payload;
}

export function acknowledgeWhatsNew(version: unknown): void {
  if (
    version !== app.getVersion() ||
    !isUpdatesSupported() ||
    getActiveUpdateSimulation()?.lastSeen
  ) {
    return;
  }
  setSetting("updates_last_seen_version", version);
}
