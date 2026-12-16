import { describe, expect, it } from "vitest";
import { SECTORS, detectSector } from "../lib/sectors";

describe("detectSector", () => {
  it.each([
    ["semiconductors", "How are chip stocks doing today?"],
    ["ai_tech", "Is big tech still a good investment?"],
    ["ev_auto", "What is happening with electric vehicles?"],
    ["energy", "Oil and gas outlook"],
    ["financials", "Banking sector health"],
    ["biotech", "Pharma pipeline news"],
    ["commodities", "Gold price analysis"],
    ["crypto", "Bitcoin market update"],
  ])("detects the %s sector from a natural-language query", (sectorId, query) => {
    const sector = detectSector(query);
    expect(sector).not.toBeNull();
    expect(sector?.id).toBe(sectorId);
    expect(SECTORS).toContain(sector);
  });

  it("is case-insensitive", () => {
    expect(detectSector("SEMICONDUCTORS")?.id).toBe("semiconductors");
    expect(detectSector("CrYpTo")?.id).toBe("crypto");
  });

  it("returns null for unknown or empty queries", () => {
    expect(detectSector("")).toBeNull();
    expect(detectSector("what is the weather today")).toBeNull();
  });
});
