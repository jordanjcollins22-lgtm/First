import { describe, expect, it } from "vitest";

import { bankNote, decideDeposit, depositKind, samePerson, zelleSender, type OpenJob } from "./deposit-match";

const job = (over: Partial<OpenJob>): OpenJob => ({
  jobId: "j1",
  customerId: "c1",
  customerName: "Meg McKinley",
  jobNumber: 195,
  jobName: "Christmas lights - garage add-on",
  owedCents: 32400,
  ...over,
});

describe("depositKind", () => {
  it("keeps client money", () => {
    expect(depositKind("MOBILE BANKING DEPOSIT")).toBe("check");
    expect(depositKind("Zelle RUTH FELL")).toBe("zelle");
    expect(depositKind("Deposit")).toBe("deposit");
  });
  it("drops Stripe payouts so nothing is counted twice", () => {
    expect(depositKind("STRIPE TRANSFER ST-E6B4Z8S4D8Z0")).toBeNull();
    expect(depositKind("TCH-Instant payment-STRIPE PAYMENTS COMPANY-ST-R9WH JSLANDSCAPIN")).toBeNull();
    expect(depositKind("Stripe CAPITAL ST-U7V5J7F0U2G1")).toBeNull();
    expect(depositKind("125730 CREDIT 12/15 14:09 STRIPE South San Fra CA")).toBeNull();
  });
  it("drops our own transfers and refunds", () => {
    expect(depositKind("056984 INTERNET XFER FR BUSINESS CHECKING XXXXXX7513")).toBeNull();
    expect(depositKind("FOREIGN ATM FEE REFUND")).toBeNull();
    expect(depositKind("Home Depot")).toBeNull();
  });
});

describe("names", () => {
  it("reads the Zelle sender", () => {
    expect(zelleSender("Zelle MARGARET MCKINLEY")).toBe("MARGARET MCKINLEY");
    expect(zelleSender("MOBILE BANKING DEPOSIT")).toBeNull();
  });
  it("matches legal name to what the client goes by", () => {
    expect(samePerson("MARGARET MCKINLEY", "Meg McKinley")).toBe(true);
    expect(samePerson("DEBORAH WHITE", "Debbie White")).toBe(true);
    expect(samePerson("RUTH FELL", "Ruth Fell")).toBe(true);
    expect(samePerson("RUTH FELL", "Bob Fell")).toBe(false);
    expect(samePerson("RUTH FELL", "Julius")).toBe(false);
  });
});

describe("decideDeposit", () => {
  const zelle = { transactionId: "t1", postedOn: "2026-12-08", amountCents: 32400, name: "Zelle MARGARET MCKINLEY" };

  it("records a Zelle from the client for exactly what one job owes", () => {
    const d = decideDeposit(zelle, { payments: [], jobs: [job({}), job({ jobId: "j2", customerName: "Ann Other" })], autoRecord: true });
    expect(d.kind).toBe("record");
    if (d.kind === "record") expect(d.job.jobId).toBe("j1");
  });

  it("links to a payment already typed in instead of recording it again", () => {
    const d = decideDeposit(zelle, {
      payments: [{ id: "p1", customerId: "c1", customerName: "Meg McKinley", amountCents: 32400, receivedOn: "2026-12-07" }],
      jobs: [job({})],
      autoRecord: true,
    });
    expect(d).toEqual({ kind: "already", paymentId: "p1" });
  });

  it("ignores a typed-in payment from too long ago", () => {
    const d = decideDeposit(zelle, {
      payments: [{ id: "p1", customerId: "c1", customerName: "Meg McKinley", amountCents: 32400, receivedOn: "2026-11-01" }],
      jobs: [job({})],
      autoRecord: true,
    });
    expect(d.kind).toBe("record");
  });

  it("never records a check on amount alone", () => {
    const check = { ...zelle, name: "MOBILE BANKING DEPOSIT" };
    const d = decideDeposit(check, { payments: [], jobs: [job({})], autoRecord: true });
    expect(d.kind).toBe("confirm");
    if (d.kind === "confirm") expect(d.suggestions[0].jobId).toBe("j1");
  });

  it("asks when the client has two jobs owing that amount", () => {
    const d = decideDeposit(zelle, { payments: [], jobs: [job({}), job({ jobId: "j2", jobNumber: 196 })], autoRecord: true });
    expect(d.kind).toBe("confirm");
    if (d.kind === "confirm") expect(d.suggestions).toHaveLength(2);
  });

  it("asks for a part payment", () => {
    const d = decideDeposit({ ...zelle, amountCents: 10000 }, { payments: [], jobs: [job({})], autoRecord: true });
    expect(d.kind).toBe("confirm");
    if (d.kind === "confirm") expect(d.suggestions[0].reason).toMatch(/part/);
  });

  it("asks instead of recording old deposits", () => {
    const d = decideDeposit(zelle, { payments: [], jobs: [job({})], autoRecord: false });
    expect(d.kind).toBe("confirm");
  });

  it("asks with no suggestions when nothing fits", () => {
    const d = decideDeposit({ ...zelle, amountCents: 3817, name: "MOBILE BANKING DEPOSIT" }, { payments: [], jobs: [job({})], autoRecord: true });
    expect(d).toEqual({ kind: "confirm", suggestions: [] });
  });

  it("writes the note with the bank's date", () => {
    expect(bankNote(zelle, "auto")).toBe("Recorded automatically from the bank: Zelle MARGARET MCKINLEY on 12/8/26");
  });
});
