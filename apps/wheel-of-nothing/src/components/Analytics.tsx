"use client";

import { useEffect } from "react";
import { loadAnalytics } from "../client/analytics.ts";

/** Counts page visits on the live site (see the privacy page). */
export function Analytics() {
  useEffect(() => loadAnalytics(window.location.hostname, document), []);
  return null;
}
