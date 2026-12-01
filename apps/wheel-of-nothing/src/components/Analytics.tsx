"use client";

import { useEffect } from "react";
import { loadAnalytics } from "../client/analytics.ts";

/**
 * Counts page visits on the live site (see the privacy page). Only for the landing, rules and
 * privacy pages: the game screens run no outside analytics code.
 */
export function Analytics() {
  useEffect(() => loadAnalytics(window.location.hostname, document), []);
  return null;
}
