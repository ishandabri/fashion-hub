import { describe, expect, it } from "vitest";
import { formatCompactINR, formatDashboardINR, formatINR, formatIndianNumber, formatPercentage, MAX_SAFE_PAISE, toPaise } from "./currency-display";

describe("currency utilities", () => {
  it("converts rupee input to paise exactly", () => {
    expect(toPaise("12,500")).toBe(1250000);
    expect(toPaise("0")).toBe(0);
    expect(() => toPaise("125.50")).toThrow("whole-rupee");
    expect(() => toPaise("90071992547410")).toThrow("too large");
  });

  it("formats Indian currency", () => {
    expect(formatINR(1250000)).toBe("₹12,500");
    expect(formatINR(125000000)).toBe("₹12,50,000");
    expect(formatINR(null)).toBe("—");
  });

  it("uses Indian compact units", () => {
    expect(formatCompactINR(95000)).toBe("₹950");
    expect(formatCompactINR(1250000)).toBe("₹13 K");
    expect(formatCompactINR(12500000)).toBe("₹1 L");
    expect(formatCompactINR(1250000000)).toBe("₹1 Cr");
    expect(formatCompactINR(9995000)).toBe("₹1 L");
    expect(formatCompactINR(999500000)).toBe("₹1 Cr");
    expect(formatCompactINR(-1250000)).toBe("₹-13 K");
    expect(MAX_SAFE_PAISE).toBe(Number.MAX_SAFE_INTEGER);
  });

  it("formats dashboard amounts with two-decimal Indian compact units above 1000 rupees", () => {
    expect(formatDashboardINR(100000)).toBe("\u20b91,000");
    expect(formatDashboardINR(101000)).toBe("\u20b91.01K");
    expect(formatDashboardINR(1250000)).toBe("\u20b912.50K");
    expect(formatDashboardINR(10000000)).toBe("\u20b91.00L");
    expect(formatDashboardINR(1000000000)).toBe("\u20b91.00Cr");
    expect(formatDashboardINR(100000)).not.toBe("\u20b91.00K");
    expect(formatDashboardINR(-101000)).toBe("\u20b9-1.01K");
    expect(formatDashboardINR(null)).toBe("\u2014");
  });

  it("formats Indian numbers", () => expect(formatIndianNumber(1250000)).toBe("12,50,000"));

  it("formats percentages", () => {
    expect(formatPercentage(64.5)).toBe("65%");
    expect(formatPercentage(null)).toBe("—");
  });
});

