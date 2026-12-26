import { describe, it, expect, vi, beforeEach } from "vitest";

const mockDoc = {
  setFillColor: vi.fn(),
  rect: vi.fn(),
  setDrawColor: vi.fn(),
  setLineWidth: vi.fn(),
  roundedRect: vi.fn(),
  setFont: vi.fn(),
  setFontSize: vi.fn(),
  setTextColor: vi.fn(),
  text: vi.fn(),
  line: vi.fn(),
  save: vi.fn(),
  addPage: vi.fn(),
  setPage: vi.fn(),
  getNumberOfPages: vi.fn(() => 1),
  splitTextToSize: vi.fn((text: string) => [text]),
  internal: {
    pageSize: {
      getWidth: () => 210,
      getHeight: () => 297,
    },
  },
};

vi.mock("jspdf", () => ({
  default: vi.fn(() => mockDoc),
}));

import { generateVerificationReportPdf } from "./generateVerificationReportPdf";

describe("generateVerificationReportPdf", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("generates and saves a PDF for a valid credential verification", () => {
    const fileName = generateVerificationReportPdf({
      valid: true,
      credentialId: "cred-1234-abcd",
      schemaType: "UniversityDegree",
      holderDid: "did:ethr:sepolia:0x1234",
      issuer: "did:ethr:sepolia:0xabcd",
      credentialHash: "0x" + "f".repeat(64),
      hashIntegrity: true,
      notRevoked: true,
      notExpired: true,
      blockchainVerified: true,
      blockNumber: 123456,
      trustScore: 92,
      trustTier: "TRUSTED",
      riskLevel: "low",
      confidence: 95,
      summary: "All cryptographic and on-chain checks passed.",
      disclosedClaims: { degree: "BSc Computer Science", gpa: "3.9" },
    });

    expect(fileName).toMatch(/^blockid-verification-report-cred-1234-ab-\d+\.pdf$/);
    expect(mockDoc.save).toHaveBeenCalledWith(fileName);
    expect(mockDoc.text).toHaveBeenCalledWith("BLOCKID VERIFICATION REPORT", 16, 14);
    expect(mockDoc.text).toHaveBeenCalledWith("VALID", expect.any(Number), expect.any(Number), { align: "center" });
    expect(mockDoc.text).toHaveBeenCalledWith(["cred-1234-abcd"], expect.any(Number), expect.any(Number));
  });

  it("renders INVALID badge when verification fails", () => {
    generateVerificationReportPdf({
      valid: false,
      credentialId: "cred-invalid-99",
      hashIntegrity: false,
      notRevoked: false,
    });

    expect(mockDoc.text).toHaveBeenCalledWith("INVALID", expect.any(Number), expect.any(Number), { align: "center" });
    expect(mockDoc.save).toHaveBeenCalled();
  });

  it("handles missing optional fields gracefully", () => {
    const fileName = generateVerificationReportPdf({ valid: true });
    expect(fileName).toMatch(/^blockid-verification-report-document-\d+\.pdf$/);
    expect(mockDoc.save).toHaveBeenCalledWith(fileName);
  });
});
