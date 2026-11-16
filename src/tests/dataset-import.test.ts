import { describe, it, expect } from "vitest";
import { parseCsv, parseCsvObjects } from "../../scripts/lib/csv";
import { buildTrainingRows, checkMappedColumns, type DatasetMapping } from "../../scripts/lib/datasetImport";

const mapping: DatasetMapping = {
  name: "test",
  source: "test",
  columns: { observed_at: "Date", crop_type: "Crop", soil_moisture: "Moisture", air_temperature: "Temp", rainfall_mm: "Rain" },
  units: { air_temperature: "F", rainfall_mm: "in" },
  label: { column: "Irrigate", trueValues: ["yes", "1"] },
};

describe("parseCsv", () => {
  it("handles quotes, commas, CRLF and a BOM", () => {
    const rows = parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n');
    expect(rows).toEqual([["a", "b"], ["x, y", 'say "hi"']]);
  });
  it("builds objects from the header row", () => {
    const { headers, records } = parseCsvObjects("A, B\n1,2\n3,4");
    expect(headers).toEqual(["A", "B"]);
    expect(records[1]).toEqual({ A: "3", B: "4" });
  });
});

describe("buildTrainingRows", () => {
  const csv = [
    "Date,Crop,Moisture,Temp,Rain,Irrigate",
    "2026-01-01,Rice,30,86,0,yes",
    "2026-01-02,Rice,60,68,1,no",
    "2026-01-03,Rice,140,70,0,no", // out of range
    "2026-01-04,Rice,50,70,0,", // empty label
    "2026-01-05,Rice,abc,70,0,no", // not a number
  ].join("\n");
  const { records } = parseCsvObjects(csv);
  const result = buildTrainingRows(records, mapping);

  it("converts units to standard units", () => {
    expect(result.rows[0].air_temperature).toBe(30);
    expect(result.rows[1].rainfall_mm).toBe(25.4);
  });
  it("parses labels and lower-cases text", () => {
    expect(result.rows[0].irrigation_needed).toBe(true);
    expect(result.rows[1].irrigation_needed).toBe(false);
    expect(result.rows[0].crop_type).toBe("rice");
  });
  it("rejects bad rows with a reason and line number", () => {
    expect(result.rows.length).toBe(2);
    expect(result.rejected.map((r) => r.line)).toEqual([4, 5, 6]);
    expect(result.rejected[0].reason).toContain("out of range");
    expect(result.rejected[1].reason).toContain("label");
    expect(result.rejected[2].reason).toContain("not a number");
  });
  it("splits by date when dates are present", () => {
    expect(result.usedChronologicalSplit).toBe(true);
    expect(result.splitCounts.train + result.splitCounts.validation + result.splitCounts.test).toBe(2);
  });
});

describe("split sizes", () => {
  it("gives roughly 70 / 15 / 15 for 100 rows", () => {
    const lines = ["Moisture,Irrigate"].concat(Array.from({ length: 100 }, (_, i) => `${20 + (i % 50)},${i % 2 ? "yes" : "no"}`));
    const m: DatasetMapping = { name: "t", source: "t", columns: { soil_moisture: "Moisture" }, label: { column: "Irrigate", trueValues: ["yes"] } };
    const r = buildTrainingRows(parseCsvObjects(lines.join("\n")).records, m);
    expect(r.usedChronologicalSplit).toBe(false);
    expect(r.splitCounts).toEqual({ train: 70, validation: 15, test: 15 });
  });
  it("is repeatable", () => {
    const lines = ["Moisture"].concat(Array.from({ length: 40 }, (_, i) => String(10 + i)));
    const m: DatasetMapping = { name: "t", source: "t", columns: { soil_moisture: "Moisture" } };
    const a = buildTrainingRows(parseCsvObjects(lines.join("\n")).records, m).rows.map((r) => r.split).join();
    const b = buildTrainingRows(parseCsvObjects(lines.join("\n")).records, m).rows.map((r) => r.split).join();
    expect(a).toBe(b);
  });
});

describe("checkMappedColumns", () => {
  it("lists mapped columns that are missing from the CSV", () => {
    expect(() => checkMappedColumns(["Date", "Moisture"], mapping)).toThrow(/"Crop"/);
  });
  it("passes when all columns exist", () => {
    expect(() => checkMappedColumns(["Date", "Crop", "Moisture", "Temp", "Rain", "Irrigate"], mapping)).not.toThrow();
  });
});
