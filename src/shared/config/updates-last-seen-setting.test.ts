import { describe, expect, it } from "vitest";
import {
  APP_SETTING_DEFAULTS,
  normalizeStoredAppSetting,
} from "./settings";

describe("updates_last_seen_version setting", () => {
  it("accepts and trims plain release versions", () => {
    expect(normalizeStoredAppSetting("updates_last_seen_version", "1.3.2")).toBe("1.3.2");
    expect(normalizeStoredAppSetting("updates_last_seen_version", " 1.3.2 ")).toBe("1.3.2");
  });

  it.each([null, undefined, "", 1.3, "1.3", "v1.3.2", "garbage"])(
    "rejects invalid stored value %s",
    (value) => {
      expect(normalizeStoredAppSetting("updates_last_seen_version", value)).toBeNull();
    }
  );

  it("defaults to null", () => {
    expect(APP_SETTING_DEFAULTS.updates_last_seen_version).toBeNull();
  });
});
