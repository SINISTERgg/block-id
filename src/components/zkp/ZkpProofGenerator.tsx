import { useEffect, useMemo, useState } from "react";
import {
  Sparkles, Loader2, Copy, Check, Download, ShieldCheck, ArrowRight, RefreshCw,
  AlertTriangle,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import {
  generateAgeProof,
  generateAttributeProof,
  generateIssuerProof,
  calldataToSnarkjsProof,
  buildIssuerMerkleProof,
  computeHolderCommitment,
  scopeToField,
  type GeneratedProof,
} from "@/services/zkp/zkp.service";
import {
  defaultMinAgeSeconds,
  fieldFromString,
  type CircuitName,
  type Groth16ProofJson,
} from "@/lib/zkp";
import { CIRCUIT_META, CIRCUIT_ORDER } from "@/data/zkpCircuits";

export interface ZkpProofEnvelope {
  circuit: CircuitName;
  publicSignals: string[];
  proof: Groth16ProofJson;
  nullifier: string;
  vcCommitment: string;
  scope: string;
}

interface ZkpProofGeneratorProps {
  /** Optional credential to pre-fill vcFingerprint, DOB, issuer, or numeric claims. */
  credential?: {
    id: string;
    credential_hash?: string | null;
    credential_data?: Record<string, unknown> | null;
  } | null;
  /** Compact mode for embedding inside modals like PresentView's Credential Picker. */
  compact?: boolean;
  /** Called whenever a proof is generated (e.g. to attach to a presentation). */
  onProofGenerated?: (envelope: ZkpProofEnvelope) => void;
  /** Optional action to hand the generated proof directly to Proof Inspector. */
  onInspectProof?: (envelope: ZkpProofEnvelope) => void;
}

function randomSecret(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return "0x" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function normalizeFingerprint(hash?: string | null): string | undefined {
  if (!hash) return undefined;
  const clean = hash.startsWith("0x") ? hash.slice(2) : hash;
  if (/^[0-9a-fA-F]{64}$/.test(clean)) return "0x" + clean;
  return undefined;
}

function extractBirthDate(data?: Record<string, unknown> | null): string {
  if (!data) return "1998-05-15";
  const subj = (data.credentialSubject as Record<string, unknown> | undefined) ?? data;
  const raw = subj.dateOfBirth ?? subj.birthDate ?? subj.dob ?? subj.birth_date;
  if (typeof raw === "string" && /^\d{4}-\d{2}-\d{2}/.test(raw)) {
    return raw.slice(0, 10);
  }
  return "1998-05-15";
}

function extractIssuerDid(data?: Record<string, unknown> | null): string {
  if (!data) return "did:ethr:sepolia:0x1111111111111111111111111111111111111111";
  const issuer = data.issuer;
  if (typeof issuer === "string" && issuer.trim()) return issuer.trim();
  if (issuer && typeof issuer === "object" && typeof (issuer as { id?: unknown }).id === "string") {
    return String((issuer as { id: string }).id);
  }
  return "did:ethr:sepolia:0x1111111111111111111111111111111111111111";
}

const ZkpProofGenerator = ({
  credential,
  compact = false,
  onProofGenerated,
  onInspectProof,
}: ZkpProofGeneratorProps) => {
  const { toast } = useToast();
  const [circuit, setCircuit] = useState<CircuitName>("age-verify");
  const [scope, setScope] = useState("blockid-verifier");
  const [secret, setSecret] = useState(() => randomSecret());

  // age-verify
  const [birthDate, setBirthDate] = useState(() => extractBirthDate(credential?.credential_data));
  const [minAgeYears, setMinAgeYears] = useState("18");

  // attribute-range
  const [attrValue, setAttrValue] = useState("85");
  const [minVal, setMinVal] = useState("50");
  const [maxVal, setMaxVal] = useState("100");

  // issuer-membership
  const [issuerDid, setIssuerDid] = useState(() => extractIssuerDid(credential?.credential_data));
  const [trustedIssuersText, setTrustedIssuersText] = useState(() =>
    [
      extractIssuerDid(credential?.credential_data),
      "did:ethr:sepolia:0x2222222222222222222222222222222222222222",
      "did:ethr:sepolia:0x3333333333333333333333333333333333333333",
    ].join("\n")
  );

  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [envelope, setEnvelope] = useState<ZkpProofEnvelope | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!credential) return;
    setBirthDate(extractBirthDate(credential.credential_data));
    const iss = extractIssuerDid(credential.credential_data);
    setIssuerDid(iss);
    setTrustedIssuersText((prev) => (prev.includes(iss) ? prev : `${iss}\n${prev}`));
  }, [credential]);

  const vcFingerprint = useMemo(
    () => normalizeFingerprint(credential?.credential_hash),
    [credential?.credential_hash]
  );

  const proofJsonString = useMemo(() => {
    if (!envelope) return "";
    return JSON.stringify(
      { publicSignals: envelope.publicSignals, proof: envelope.proof },
      null,
      2
    );
  }, [envelope]);

  const handleGenerate = async () => {
    setGenerating(true);
    setError(null);
    try {
      let generated: GeneratedProof | null = null;
      const holderCommitment = await computeHolderCommitment(secret);

      if (circuit === "age-verify") {
        const birthMs = Date.parse(birthDate);
        if (Number.isNaN(birthMs)) throw new Error("Enter a valid birth date (YYYY-MM-DD)");
        const years = Number(minAgeYears);
        if (!Number.isFinite(years) || years < 1 || years > 150) {
          throw new Error("Minimum age must be between 1 and 150");
        }
        const birthTimestamp = Math.floor(birthMs / 1000);
        const referenceTimestamp = Math.floor(Date.now() / 1000);
        generated = await generateAgeProof(
          {
            birthTimestamp,
            referenceTimestamp,
            minAgeSeconds: defaultMinAgeSeconds(Math.floor(years)),
            vcFingerprint,
            holderCommitment,
          },
          secret,
          scope
        );
        if (!generated) {
          throw new Error(`Age requirement not met (must be at least ${years} years old)`);
        }
      } else if (circuit === "attribute-range") {
        const value = BigInt(attrValue.trim());
        const minValue = BigInt(minVal.trim());
        const maxValue = BigInt(maxVal.trim());
        generated = await generateAttributeProof(
          { value, minValue, maxValue, vcFingerprint, holderCommitment },
          secret,
          scope
        );
        if (!generated) {
          throw new Error(`Value ${value} is outside [${minValue}, ${maxValue}]`);
        }
      } else {
        const trustedList = trustedIssuersText
          .split(/\r?\n|,/)
          .map((s) => s.trim())
          .filter(Boolean);
        const merkle = await buildIssuerMerkleProof(issuerDid, trustedList);
        generated = await generateIssuerProof({
          leaf: merkle.leaf,
          root: merkle.root,
          scope: scopeToField(scope),
          secret: fieldFromString(secret).toString(),
          pathElements: merkle.pathElements,
          pathIndices: merkle.pathIndices,
          vcFingerprint,
          holderCommitment,
        });
      }

      const nextEnvelope: ZkpProofEnvelope = {
        circuit: generated.circuit,
        publicSignals: generated.publicSignals,
        proof: calldataToSnarkjsProof(generated.proof),
        nullifier: generated.nullifier,
        vcCommitment: generated.vcCommitment,
        scope,
      };
      setEnvelope(nextEnvelope);
      onProofGenerated?.(nextEnvelope);
      toast({
        title: "Groth16 proof generated",
        description: `${generated.circuit} · ${generated.publicSignals.length} public signals`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      toast({ title: "Proof generation failed", description: msg, variant: "destructive" });
    } finally {
      setGenerating(false);
    }
  };

  const copyJson = () => {
    if (!proofJsonString) return;
    navigator.clipboard.writeText(proofJsonString);
    setCopied(true);
    toast({ title: "Proof JSON copied" });
    setTimeout(() => setCopied(false), 2000);
  };

  const downloadJson = () => {
    if (!proofJsonString || !envelope) return;
    const blob = new Blob([proofJsonString], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `blockid-zkp-${envelope.circuit}-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const content = (
    <div className="space-y-4">
      {!compact && (
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-lg bg-verifier/15 flex items-center justify-center">
            <Sparkles className="h-4 w-4 text-verifier" />
          </div>
          <div>
            <h3 className="font-display font-semibold text-foreground">Proof Generator</h3>
            <p className="text-xs text-muted-foreground">
              Generate a real Groth16 zero-knowledge proof in WebAssembly using snarkjs
            </p>
          </div>
        </div>
      )}

      {/* Circuit selector */}
      <div className="space-y-2">
        <Label className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
          Circuit
        </Label>
        <div className={`grid grid-cols-1 ${compact ? "sm:grid-cols-3" : "sm:grid-cols-3"} gap-2`}>
          {CIRCUIT_ORDER.map((c) => {
            const meta = CIRCUIT_META[c];
            const active = circuit === c;
            return (
              <button
                key={c}
                type="button"
                onClick={() => {
                  setCircuit(c);
                  setEnvelope(null);
                  setError(null);
                }}
                className={`rounded-lg border p-2.5 text-left transition-colors ${
                  active
                    ? "border-verifier bg-verifier/10 text-foreground"
                    : "border-border bg-muted/20 text-muted-foreground hover:text-foreground"
                }`}
              >
                <p className="font-mono text-xs font-semibold">{c}</p>
                {!compact && (
                  <p className="text-[11px] text-muted-foreground mt-0.5 line-clamp-2">{meta.claim}</p>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Circuit-specific inputs */}
      {circuit === "age-verify" && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="zkp-dob" className="text-xs">Private Date of Birth</Label>
            <Input
              id="zkp-dob"
              type="date"
              value={birthDate}
              onChange={(e) => setBirthDate(e.target.value)}
              className="input-solid text-xs font-mono"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="zkp-min-age" className="text-xs">Minimum Age (Years)</Label>
            <Input
              id="zkp-min-age"
              type="number"
              min={1}
              max={150}
              value={minAgeYears}
              onChange={(e) => setMinAgeYears(e.target.value)}
              className="input-solid text-xs font-mono"
            />
          </div>
        </div>
      )}

      {circuit === "attribute-range" && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="zkp-attr-val" className="text-xs">Private Value</Label>
            <Input
              id="zkp-attr-val"
              type="number"
              value={attrValue}
              onChange={(e) => setAttrValue(e.target.value)}
              className="input-solid text-xs font-mono"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="zkp-min-val" className="text-xs">Min Bound</Label>
            <Input
              id="zkp-min-val"
              type="number"
              value={minVal}
              onChange={(e) => setMinVal(e.target.value)}
              className="input-solid text-xs font-mono"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="zkp-max-val" className="text-xs">Max Bound</Label>
            <Input
              id="zkp-max-val"
              type="number"
              value={maxVal}
              onChange={(e) => setMaxVal(e.target.value)}
              className="input-solid text-xs font-mono"
            />
          </div>
        </div>
      )}

      {circuit === "issuer-membership" && (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="zkp-issuer-did" className="text-xs">Private Issuer DID / ID</Label>
            <Input
              id="zkp-issuer-did"
              value={issuerDid}
              onChange={(e) => setIssuerDid(e.target.value)}
              className="input-solid text-xs font-mono"
              placeholder="did:ethr:sepolia:0x..."
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="zkp-trusted-issuers" className="text-xs">
              Trusted Issuers Merkle Set (one per line)
            </Label>
            <Textarea
              id="zkp-trusted-issuers"
              rows={3}
              value={trustedIssuersText}
              onChange={(e) => setTrustedIssuersText(e.target.value)}
              className="input-solid text-xs font-mono"
            />
          </div>
        </div>
      )}

      {/* Scope & Holder Secret */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="zkp-scope" className="text-xs">Verifier Scope (Domain)</Label>
          <Input
            id="zkp-scope"
            value={scope}
            onChange={(e) => setScope(e.target.value)}
            className="input-solid text-xs font-mono"
            placeholder="blockid-verifier"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="zkp-secret" className="text-xs">Holder Secret (Private Witness)</Label>
          <div className="flex gap-1.5">
            <Input
              id="zkp-secret"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              className="input-solid text-xs font-mono"
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-9 w-9 shrink-0"
              onClick={() => setSecret(randomSecret())}
              title="Generate random secret"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>

      {vcFingerprint && (
        <p className="font-mono text-[10px] text-muted-foreground truncate" title={vcFingerprint}>
          Bound to VC fingerprint: {vcFingerprint}
        </p>
      )}

      <Button
        type="button"
        className="btn-primary gap-2"
        onClick={handleGenerate}
        disabled={generating}
      >
        {generating ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" /> Generating Groth16 Proof…
          </>
        ) : (
          <>
            <Sparkles className="h-4 w-4" /> Generate Proof
          </>
        )}
      </Button>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {envelope && (
        <div className="space-y-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-500">
              <ShieldCheck className="h-4 w-4" />
              Proof ready ({envelope.circuit} · {envelope.publicSignals.length} signals)
            </span>
            <div className="flex items-center gap-1.5 flex-wrap">
              <Button type="button" variant="outline" size="sm" className="h-7 gap-1 text-xs" onClick={copyJson}>
                {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                Copy JSON
              </Button>
              <Button type="button" variant="outline" size="sm" className="h-7 gap-1 text-xs" onClick={downloadJson}>
                <Download className="h-3 w-3" /> Download
              </Button>
              {onInspectProof && (
                <Button
                  type="button"
                  size="sm"
                  className="h-7 gap-1 text-xs btn-primary"
                  onClick={() => onInspectProof(envelope)}
                >
                  Verify in Proof Inspector <ArrowRight className="h-3 w-3" />
                </Button>
              )}
            </div>
          </div>

          <p className="font-mono text-[10px] text-muted-foreground break-all">
            Nullifier: {envelope.nullifier}
          </p>

          {!compact && (
            <pre className="max-h-48 overflow-auto rounded-md bg-background/80 border border-border p-2.5 font-mono text-[10px] text-muted-foreground">
              {proofJsonString}
            </pre>
          )}
        </div>
      )}
    </div>
  );

  if (compact) return content;

  return (
    <Card className="solid-card">
      <CardContent className="pt-6">{content}</CardContent>
    </Card>
  );
};

export default ZkpProofGenerator;
