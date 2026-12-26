import jsPDF from "jspdf";

export interface VerificationReportPdfData {
  valid: boolean;
  credentialId?: string | null;
  schemaType?: string | null;
  holderDid?: string | null;
  issuer?: string | null;
  credentialHash?: string | null;
  expiresAt?: string | null;
  verifiedAt?: string | null;
  hashIntegrity?: boolean | null;
  notRevoked?: boolean | null;
  notExpired?: boolean | null;
  blockchainAnchor?: string | null;
  blockchainVerified?: boolean | null;
  blockNumber?: number | string | null;
  signatureSigned?: boolean | null;
  signatureType?: string | null;
  signatureSigner?: string | null;
  zkpCircuit?: string | null;
  zkpProofValid?: boolean | null;
  zkpOnChainValid?: boolean | null;
  zkpNullifier?: string | null;
  trustScore?: number | null;
  trustTier?: string | null;
  riskLevel?: string | null;
  confidence?: number | null;
  summary?: string | null;
  findings?: string[];
  disclosedClaims?: Record<string, unknown> | null;
}

function formatClaimValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (Array.isArray(value)) {
    return value.map((v) => (typeof v === "object" ? JSON.stringify(v) : String(v))).join(", ");
  }
  return JSON.stringify(value);
}

function triLabel(value: boolean | null | undefined, passText: string, failText: string, unknownText = "Not checked"): string {
  if (value === true) return passText;
  if (value === false) return failText;
  return unknownText;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function generateVerificationReportPdf(report: VerificationReportPdfData): string {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;
  let y = margin;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageHeight - 20) {
      doc.addPage();
      y = margin;
    }
  };

  const drawSectionHeader = (title: string) => {
    ensureSpace(14);
    doc.setFillColor(241, 245, 249);
    doc.rect(margin, y, contentWidth, 7, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(30, 41, 59);
    doc.text(title.toUpperCase(), margin + 3, y + 4.8);
    y += 11;
  };

  const drawKeyValue = (label: string, value: string, mono = false) => {
    const labelWidth = 44;
    const valueWidth = contentWidth - labelWidth - 2;
    doc.setFont(mono ? "courier" : "helvetica", "normal");
    doc.setFontSize(8.5);
    const lines = doc.splitTextToSize(value || "—", valueWidth) as string[];
    const rowHeight = Math.max(5.5, lines.length * 4.2 + 1.5);
    ensureSpace(rowHeight);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(label, margin, y);

    doc.setFont(mono ? "courier" : "helvetica", "normal");
    doc.setTextColor(15, 23, 42);
    doc.text(lines, margin + labelWidth, y);
    y += rowHeight;
  };

  // Top accent bar
  if (report.valid) {
    doc.setFillColor(16, 185, 129);
  } else {
    doc.setFillColor(220, 38, 38);
  }
  doc.rect(0, 0, pageWidth, 4, "F");

  // Header
  y = 14;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(17);
  doc.setTextColor(15, 23, 42);
  doc.text("BLOCKID VERIFICATION REPORT", margin, y);

  // Verdict badge
  const badgeText = report.valid ? "VALID" : "INVALID";
  const badgeW = 26;
  const badgeX = pageWidth - margin - badgeW;
  if (report.valid) {
    doc.setFillColor(209, 250, 229);
    doc.setDrawColor(16, 185, 129);
    doc.setTextColor(6, 95, 70);
  } else {
    doc.setFillColor(254, 226, 226);
    doc.setDrawColor(220, 38, 38);
    doc.setTextColor(153, 27, 27);
  }
  doc.roundedRect(badgeX, y - 6, badgeW, 8, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.text(badgeText, badgeX + badgeW / 2, y - 0.8, { align: "center" });

  y += 6;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`Generated: ${formatDate(new Date().toISOString())}`, margin, y);
  y += 7;

  // Credential & Identity Summary
  drawSectionHeader("Credential & Identity");
  drawKeyValue("Credential ID", report.credentialId || "—", true);
  drawKeyValue("Credential Type", report.schemaType || "—");
  drawKeyValue("Holder DID", report.holderDid || "—", true);
  drawKeyValue("Issuer", report.issuer || "—", true);
  drawKeyValue("Credential Hash", report.credentialHash || "—", true);
  drawKeyValue("Verified At", formatDate(report.verifiedAt || new Date().toISOString()));
  drawKeyValue("Expires At", report.expiresAt ? formatDate(report.expiresAt) : "No expiration");
  y += 3;

  // Verification Checks
  drawSectionHeader("Verification Checks");
  drawKeyValue("Hash Integrity", triLabel(report.hashIntegrity, "Valid", "Tampered"));
  drawKeyValue("Revocation Status", triLabel(report.notRevoked, "Active (Not Revoked)", "Revoked"));
  drawKeyValue("Expiry Status", triLabel(report.notExpired ?? true, "Valid", "Expired"));
  drawKeyValue(
    "On-Chain Anchor",
    report.blockchainVerified
      ? `Verified${report.blockNumber ? ` (Block #${report.blockNumber})` : ""}`
      : report.blockchainAnchor
        ? `Anchor present: ${report.blockchainAnchor}`
        : "Not anchored / Not checked",
    !!report.blockchainAnchor
  );
  if (report.signatureType || report.signatureSigned !== undefined) {
    const sigText = report.signatureSigned
      ? `Wallet Signed (${report.signatureType || "EIP-712"})${report.signatureSigner ? ` by ${report.signatureSigner}` : ""}`
      : `Simulated / Unsigned (${report.signatureType || "Unknown"})`;
    drawKeyValue("Holder Signature", sigText);
  }
  if (report.zkpCircuit) {
    const zkpParts = [
      `Circuit: ${report.zkpCircuit}`,
      `Local: ${triLabel(report.zkpProofValid, "Valid", "Invalid")}`,
    ];
    if (report.zkpOnChainValid !== null && report.zkpOnChainValid !== undefined) {
      zkpParts.push(`On-chain: ${triLabel(report.zkpOnChainValid, "Valid", "Invalid")}`);
    }
    if (report.zkpNullifier) {
      zkpParts.push(`Nullifier: ${report.zkpNullifier}`);
    }
    drawKeyValue("Zero-Knowledge Proof", zkpParts.join(" | "), true);
  }
  y += 3;

  // Trust & AI Analysis
  if (typeof report.trustScore === "number" || report.summary || (report.findings && report.findings.length > 0)) {
    drawSectionHeader("Trust & AI Analysis");
    if (typeof report.trustScore === "number") {
      const scoreParts = [`${Math.round(report.trustScore)}/100`];
      if (report.trustTier) scoreParts.push(`Tier: ${report.trustTier}`);
      if (report.riskLevel) scoreParts.push(`Risk: ${report.riskLevel.toUpperCase()}`);
      if (typeof report.confidence === "number" && report.confidence > 0) {
        scoreParts.push(`Confidence: ${Math.round(report.confidence)}%`);
      }
      drawKeyValue("Trust Score", scoreParts.join("  |  "));
    }
    if (report.summary) {
      drawKeyValue("AI Summary", report.summary);
    }
    if (report.findings && report.findings.length > 0) {
      report.findings.slice(0, 8).forEach((finding, idx) => {
        drawKeyValue(idx === 0 ? "Findings" : "", `• ${finding}`);
      });
    }
    y += 3;
  }

  // Disclosed Claims
  if (report.disclosedClaims && Object.keys(report.disclosedClaims).length > 0) {
    const subject = (report.disclosedClaims.credentialSubject &&
      typeof report.disclosedClaims.credentialSubject === "object" &&
      !Array.isArray(report.disclosedClaims.credentialSubject)
      ? report.disclosedClaims.credentialSubject
      : report.disclosedClaims) as Record<string, unknown>;

    const entries = Object.entries(subject).filter(([k]) => k !== "id" && k !== "proof");
    if (entries.length > 0) {
      drawSectionHeader("Disclosed Claims");
      entries.forEach(([key, val]) => {
        const label = key.replace(/([A-Z])/g, " $1").replace(/[_-]/g, " ").replace(/^\w/, (c) => c.toUpperCase()).trim();
        drawKeyValue(label, formatClaimValue(val));
      });
    }
  }

  // Footer on every page
  const totalPages = (doc as any).getNumberOfPages ? (doc as any).getNumberOfPages() : 1;
  for (let i = 1; i <= totalPages; i++) {
    if ((doc as any).setPage) (doc as any).setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.line(margin, pageHeight - 14, pageWidth - margin, pageHeight - 14);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text("BlockID Decentralized Identity Verification Report", margin, pageHeight - 9);
    doc.text(`Page ${i} of ${totalPages}`, pageWidth - margin, pageHeight - 9, { align: "right" });
  }

  const shortId = (report.credentialId || "document").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 12) || "document";
  const fileName = `blockid-verification-report-${shortId}-${Date.now()}.pdf`;
  doc.save(fileName);
  return fileName;
}
