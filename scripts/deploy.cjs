const { ethers, artifacts, network } = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  if (network.name !== "sepolia") {
    throw new Error(`Refusing deployment on unexpected network: ${network.name}`);
  }
  const [deployer] = await ethers.getSigners();
  const balance = await ethers.provider.getBalance(deployer.address);
  console.log("Deploying BlockBidAuction with:", deployer.address);
  console.log("Sepolia balance:", ethers.formatEther(balance), "ETH");
  const Factory = await ethers.getContractFactory("BlockBidAuction");
  const contract = await Factory.deploy();
  const deploymentTx = contract.deploymentTransaction();
  await contract.waitForDeployment();
  const address = await contract.getAddress();
  const artifact = await artifacts.readArtifact("BlockBidAuction");
  const outDir = path.join(__dirname, "..", "frontend", "src", "generated");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "contract.json"), JSON.stringify({
    address,
    chainId: 11155111,
    network: "sepolia",
    deploymentTx: deploymentTx ? deploymentTx.hash : null,
    deployer: deployer.address,
    abi: artifact.abi
  }, null, 2));
  console.log("Contract address:", address);
  console.log("Deployment tx:", deploymentTx ? deploymentTx.hash : "unknown");
  console.log("Explorer:", `https://sepolia.etherscan.io/address/${address}`);
  console.log("Frontend contract config written to frontend/src/generated/contract.json");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
