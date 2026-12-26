import { describe, it, expect } from "vitest";
import { calldataToSnarkjsProof } from "./zkp.service";
import { parseProofEnvelope } from "@/components/verifier/ZkpProofPanel";

describe("calldataToSnarkjsProof", () => {
  it("produces a proof envelope accepted by parseProofEnvelope", () => {
    const proof = calldataToSnarkjsProof({
      a: ["1", "2"],
      b: [
        ["3", "4"],
        ["5", "6"],
      ],
      c: ["7", "8"],
    });

    const parsed = parseProofEnvelope(
      {
        publicSignals: ["10", "11", "12", "13", "14", "15", "16", "17", "18"],
        proof,
      },
      "age-verify"
    );

    expect(parsed.circuit).toBe("age-verify");
    expect(parsed.publicSignals).toHaveLength(9);
    expect(parsed.proof.pi_a).toEqual(["1", "2", "1"]);
    expect(parsed.proof.pi_b[0]).toEqual(["3", "4"]);
    expect(parsed.proof.pi_b[1]).toEqual(["5", "6"]);
    expect(parsed.proof.pi_c).toEqual(["7", "8", "1"]);
  });
});
