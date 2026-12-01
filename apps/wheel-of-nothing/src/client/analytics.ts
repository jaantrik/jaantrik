// Cloudflare Web Analytics, added by hand so it is visible here and runs only on the live site:
// local runs, previews and forks are not counted. The beacon drops the URL fragment, which is
// where room codes live; e2e/analytics.spec.ts checks that against the real script.

import { SITE_URL } from "../app/site.ts";

export const BEACON_SRC = "https://static.cloudflareinsights.com/beacon.min.js";
/** Public by design: it appears in every page's source. */
const BEACON_TOKEN = "f34e2141f1f44d84910eb9adcac2dbe0";

/** Add the beacon to the page, once, if it is being viewed on the live site. */
export function loadAnalytics(hostname: string, doc: Document): void {
  if (hostname !== new URL(SITE_URL).hostname) return;
  if (doc.querySelector(`script[src="${BEACON_SRC}"]`)) return;
  const script = doc.createElement("script");
  script.type = "module";
  script.src = BEACON_SRC;
  script.dataset["cfBeacon"] = JSON.stringify({ token: BEACON_TOKEN });
  doc.body.append(script);
}
