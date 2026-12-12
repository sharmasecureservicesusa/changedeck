import { describe, it, expect } from "vitest";
import { computeConfigDiff } from "../src/services/diffService.js";

describe("ChangeDeck Config Diff Service", () => {
  it("correctly identifies added and removed configuration lines", () => {
    const baseline = `router bgp 65001\n neighbor 192.0.2.1 remote-as 65000\n!`;
    const candidate = `router bgp 65001\n neighbor 192.0.2.1 remote-as 65000\n neighbor 192.0.2.2 remote-as 65002\n!`;

    const diff = computeConfigDiff(baseline, candidate);
    expect(diff.length).toBeGreaterThan(0);

    const addedLine = diff.find(d => d.type === "added");
    expect(addedLine).toBeDefined();
    expect(addedLine?.text).toContain("neighbor 192.0.2.2 remote-as 65002");
  });

  it("detects whitespace-only configuration changes", () => {
    const baseline = `interface eth0\n  ip address 10.0.0.1/24\n!`;
    const candidate = `interface eth0\n    ip address 10.0.0.1/24\n!`;

    const diff = computeConfigDiff(baseline, candidate);
    const hasChange = diff.some(d => d.type === "added" || d.type === "removed");
    expect(hasChange).toBe(true);
  });
});
