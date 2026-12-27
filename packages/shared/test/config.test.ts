import { describe, expect, it } from "vitest";
import { parseConfig } from "../src/config.js";
import exampleConfig from "../../../config.example.json" with { type: "json" };

describe("parseConfig", () => {
  it("accepts config.example.json", () => {
    const config = parseConfig(exampleConfig);
    expect(config.owner.name).toBe("Alex Example");
    expect(config.accounts).toHaveLength(3);
  });

  it("fills in defaults for an owner-only config", () => {
    const config = parseConfig({ owner: { name: "Alex" } });
    expect(config.owner.timezone).toBe("Europe/London");
    expect(config.accounts).toEqual([]);
    expect(config.timer.idleMinutes).toBe(10);
  });

  it("rejects a config missing the owner", () => {
    expect(() => parseConfig({})).toThrow();
  });
});
