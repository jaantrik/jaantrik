import { describe, expect, it } from "vitest";
import { escapeWifi, wifiQrPayload } from "../../src/lib/wifi.ts";

describe("Wi-Fi QR", () => {
  it("escapes reserved characters", () => {
    expect(escapeWifi('a\\b;c,d:e"f')).toBe('a\\\\b\\;c\\,d\\:e\\"f');
  });

  it("builds the payload", () => {
    expect(wifiQrPayload({ ssid: "Home;Net", password: "p:w", security: "WPA" })).toBe(
      "WIFI:T:WPA;S:Home\\;Net;P:p\\:w;;",
    );
    expect(wifiQrPayload({ ssid: "Cafe", password: "ignored", security: "nopass" })).toBe(
      "WIFI:T:nopass;S:Cafe;;",
    );
  });
});
