import { describe, expect, it } from "vitest";

import { buildPairingLink } from "./pairing-link";

describe("buildPairingLink", () => {
  it("keeps the LAN link format", () => {
    expect(
      buildPairingLink({
        webUrl: "http://192.168.1.5:4173",
        apiUrl: "http://192.168.1.5:3001",
        token: "a b",
      })
    ).toBe(
      "http://192.168.1.5:4173/connect#api=http%3A%2F%2F192.168.1.5%3A3001&token=a%20b"
    );
  });

  it("builds the secure link from the public origin", () => {
    const origin = "https://pc.example.ts.net";
    expect(
      buildPairingLink({ webUrl: origin, apiUrl: origin, token: "t" })
    ).toBe(
      "https://pc.example.ts.net/connect#api=https%3A%2F%2Fpc.example.ts.net&token=t"
    );
  });
});
