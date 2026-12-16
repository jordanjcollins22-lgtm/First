import { describe, expect, it } from "vitest";

import { crewReportAlert, isCrewReportKind, isCrewReportPhoto } from "./crew-reports";

const JOB = "0b9d6a52-6a52-4d1c-9a43-0d0a3a5e1f11";

describe("crew reports", () => {
  it("knows the two kinds", () => {
    expect(isCrewReportKind("extra_work")).toBe(true);
    expect(isCrewReportKind("position_change")).toBe(true);
    expect(isCrewReportKind("refund")).toBe(false);
  });

  it("only takes photos from the job's own folder", () => {
    const name = "3f2c1b9e-7a55-4c1e-8f0a-2b6d9e4c7a10.jpg";
    expect(isCrewReportPhoto(JOB, `crew-reports/${JOB}/${name}`)).toBe(true);
    expect(isCrewReportPhoto(JOB, `crew-reports/another-job/${name}`)).toBe(false);
    expect(isCrewReportPhoto(JOB, `crew-reports/${JOB}/../${name}`)).toBe(false);
    expect(isCrewReportPhoto(JOB, `${JOB}/client-01.jpg`)).toBe(false);
  });

  it("tells the office a moved item needs a reprint", () => {
    const text = crewReportAlert({
      kind: "position_change",
      clientName: "Bill Kondrat",
      area: "Garage",
      note: "Controller is behind the gutter on the right side of the garage, not on the porch.",
      reporterName: "Jordan",
      photos: 1,
      link: "https://app.jslandscapingmd.com/crew/x",
    });
    expect(text).toContain("Bill Kondrat: something was moved on site (Garage).");
    expect(text).toContain("needs a reprint");
    expect(text).toContain("From Jordan.");
    expect(text).toContain("1 photo.");
  });

  it("says extra work is the client asking, with no price", () => {
    const text = crewReportAlert({
      kind: "extra_work",
      clientName: "Ruth Fell",
      area: "",
      note: "Wants the side bed mulched too.",
      reporterName: "",
      photos: 0,
      link: "https://app.jslandscapingmd.com/crew/x",
    });
    expect(text).toContain("Ruth Fell: client is asking for more work.");
    expect(text).not.toContain("$");
  });
});
