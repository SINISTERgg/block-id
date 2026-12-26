import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { ethers } from "ethers";

dotenv.config();

const RPC_URL = process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";
const PRIVATE_KEY = process.env.DEPLOYER_PRIVATE_KEY;

if (!PRIVATE_KEY) {
  throw new Error("DEPLOYER_PRIVATE_KEY is missing in .env");
}

const CIRCUITS = ["age-verify", "attribute-range", "issuer-membership"];

function packG2(pt) {
  // snarkjs verification_key.json stores G2 as [[x_re, x_im], [y_re, y_im], ["1", "0"]]
  // EIP-197 precompile expects [x_im, x_re, y_im, y_re]
  return [pt[0][1], pt[0][0], pt[1][1], pt[1][0]];
}

async function main() {
  const provider = new ethers.JsonRpcProvider(RPC_URL);
  const wallet = new ethers.Wallet(PRIVATE_KEY, provider);
  console.log("Deploying ZKPVerifier from:", wallet.address);

  const artifactPath = path.resolve("artifacts/contracts/ZKPVerifier.sol/ZKPVerifier.json");
  const artifact = JSON.parse(fs.readFileSync(artifactPath, "utf8"));

  const factory = new ethers.ContractFactory(artifact.abi, artifact.bytecode, wallet);
  const contract = await factory.deploy();
  console.log("Deploy tx:", contract.deploymentTransaction().hash);
  await contract.waitForDeployment();
  const address = await contract.getAddress();
  console.log("ZKPVerifier deployed at:", address);

  for (const circuit of CIRCUITS) {
    const vkeyPath = path.resolve("public/zkp", circuit, "verification_key.json");
    const vkey = JSON.parse(fs.readFileSync(vkeyPath, "utf8"));
    const circuitId = ethers.keccak256(ethers.toUtf8Bytes(circuit));
    const alfa1 = [vkey.vk_alpha_1[0], vkey.vk_alpha_1[1]];
    const beta2 = packG2(vkey.vk_beta_2);
    const gamma2 = packG2(vkey.vk_gamma_2);
    const delta2 = packG2(vkey.vk_delta_2);
    const icFlat = vkey.IC.flatMap((pt) => [pt[0], pt[1]]);

    console.log(`Registering ${circuit} (${circuitId})...`);
    const tx = await contract.registerVerificationKey(circuitId, alfa1, beta2, gamma2, delta2, icFlat);
    await tx.wait();
    const registered = await contract.circuitRegistered(circuitId);
    console.log(`  registered: ${registered}`);
  }

  // Update .env
  const envPath = path.resolve(".env");
  let envContent = fs.readFileSync(envPath, "utf8");
  if (/^VITE_ZKP_VERIFIER_ADDRESS=.*$/m.test(envContent)) {
    envContent = envContent.replace(/^VITE_ZKP_VERIFIER_ADDRESS=.*$/m, `VITE_ZKP_VERIFIER_ADDRESS=${address}`);
  } else {
    envContent += `\nVITE_ZKP_VERIFIER_ADDRESS=${address}\n`;
  }
  fs.writeFileSync(envPath, envContent, "utf8");
  console.log("Updated .env VITE_ZKP_VERIFIER_ADDRESS =", address);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
