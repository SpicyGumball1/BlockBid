const { expect } = require("chai");
const { ethers } = require("hardhat");

const coder = ethers.AbiCoder.defaultAbiCoder();
async function commitHash(c, id, bidder, value, salt) {
  const { chainId } = await ethers.provider.getNetwork();
  return ethers.keccak256(coder.encode(
    ["uint256", "address", "uint256", "string", "uint256", "address"],
    [id, bidder, value, salt, chainId, await c.getAddress()]));
}

describe("BlockBidAuction", function () {
  let auction, admin, seller, alice, bob, viewer;
  const reserve = ethers.parseEther("0.5");
  const minDuration = 60;

  async function createAuction(overrides = {}) {
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const params = {
      itemName: "Vintage Camera",
      metadataURI: "https://example.test/item/1",
      reservePrice: reserve,
      startAt: BigInt(now + 65),
      commitDuration: minDuration,
      revealDuration: minDuration,
      ...overrides,
    };
    const tx = await auction.connect(seller).createAuction(
      params.itemName, params.metadataURI, params.reservePrice,
      params.startAt, params.commitDuration, params.revealDuration
    );
    await tx.wait();
    return 1n;
  }

  async function moveTo(time) {
    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(time)]);
    await ethers.provider.send("evm_mine", []);
  }

  async function commit(id, bidder, value, salt, deposit) {
    const hash = await commitHash(auction, id, bidder.address, value, salt);
    await auction.connect(bidder).commitBid(id, hash, { value: deposit });
  }

  beforeEach(async function () {
    [admin, seller, alice, bob, viewer] = await ethers.getSigners();
    const Factory = await ethers.getContractFactory("BlockBidAuction");
    auction = await Factory.deploy();
    await auction.waitForDeployment();
    await auction.grantRole(await auction.SELLER_ROLE(), seller.address);
    await auction.connect(alice).registerAsBidder();
    await auction.connect(bob).registerAsBidder();
    await auction.connect(viewer).registerAsViewer();
  });

  it("grants the initial roles and supports self-registration", async function () {
    expect(await auction.hasRole(await auction.ADMIN_ROLE(), admin.address)).to.equal(true);
    expect(await auction.hasRole(await auction.SELLER_ROLE(), admin.address)).to.equal(true);
    expect(await auction.hasRole(await auction.BIDDER_ROLE(), alice.address)).to.equal(true);
    expect(await auction.hasRole(await auction.VIEWER_ROLE(), viewer.address)).to.equal(true);
    await expect(auction.connect(alice).grantRole(await auction.SELLER_ROLE(), bob.address)).to.be.reverted;
  });

  it("enforces role checks and on-chain auction CRUD (create, read, update, soft delete)", async function () {
    await expect(auction.connect(alice).createAuction("x", "", reserve, 9999999999, 60, 60))
      .to.be.reverted;
    const id = await createAuction();
    const before = await auction.connect(viewer).getAuction(id);
    expect(before.itemName).to.equal("Vintage Camera");
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await auction.connect(seller).updateAuction(id, "Updated Camera", "ipfs://updated", reserve, now + 300, 60, 60);
    expect((await auction.connect(viewer).getAuction(id)).itemName).to.equal("Updated Camera");
    await auction.connect(seller).deleteAuction(id);
    expect((await auction.connect(viewer).getAuction(id)).deleted).to.equal(true);
  });

  it("runs commit-reveal, picks the highest valid bid, and credits refunds/proceeds", async function () {
    const id = await createAuction();
    // The deployer/admin is also a Viewer in this starter deployment.
    const created = await auction.connect(admin).getAuction(id);
    const commitEnd = BigInt(created.startAt) + BigInt(created.commitDuration);
    const revealEnd = commitEnd + BigInt(created.revealDuration);

    const aliceBid = ethers.parseEther("1.0");
    const bobBid = ethers.parseEther("1.5");
    await moveTo(created.startAt);
    await commit(id, alice, aliceBid, "alice-secret-unique", ethers.parseEther("2"));
    await commit(id, bob, bobBid, "bob-secret-unique", ethers.parseEther("2"));
    await moveTo(commitEnd);
    await auction.connect(alice).revealBid(id, aliceBid, "alice-secret-unique");
    await auction.connect(bob).revealBid(id, bobBid, "bob-secret-unique");

    const state = await auction.connect(admin).getAuction(id);
    expect(state.highestBidder).to.equal(bob.address);
    expect(state.highestBid).to.equal(bobBid);
    expect(await auction.connect(alice).getMyRefund(id)).to.equal(ethers.parseEther("2"));
    expect(await auction.connect(bob).getMyRefund(id)).to.equal(ethers.parseEther("0.5"));

    await moveTo(revealEnd);
    await auction.finalizeAuction(id);
    expect(await auction.getSellerProceeds(id)).to.equal(bobBid);
    await auction.connect(bob).withdrawRefund(id);
    await auction.connect(alice).withdrawRefund(id);
    await auction.connect(seller).withdrawSellerProceeds(id);
    expect(await auction.getSellerProceeds(id)).to.equal(0n);
  });

  it("refunds an invalid bid and allows refund withdrawal", async function () {
    const id = await createAuction();
    const created = await auction.getAuction(id);
    const commitEnd = BigInt(created.startAt) + BigInt(created.commitDuration);
    const value = ethers.parseEther("0.2");
    await moveTo(created.startAt);
    await commit(id, alice, value, "below-reserve", ethers.parseEther("1"));
    await moveTo(commitEnd);
    await auction.connect(alice).revealBid(id, value, "below-reserve");
    expect(await auction.connect(alice).getMyRefund(id)).to.equal(ethers.parseEther("1"));
    await auction.connect(alice).withdrawRefund(id);
    expect(await auction.connect(alice).getMyRefund(id)).to.equal(0n);
  });

  it("lets non-revealing bidders claim deposits when no valid winner exists", async function () {
    const id = await createAuction();
    const created = await auction.getAuction(id);
    const commitEnd = BigInt(created.startAt) + BigInt(created.commitDuration);
    const revealEnd = commitEnd + BigInt(created.revealDuration);
    await moveTo(created.startAt);
    await commit(id, alice, ethers.parseEther("0.2"), "alice-invalid", ethers.parseEther("1"));
    await commit(id, bob, ethers.parseEther("0.8"), "bob-no-reveal", ethers.parseEther("1"));
    await moveTo(commitEnd);
    await auction.connect(alice).revealBid(id, ethers.parseEther("0.2"), "alice-invalid");
    await moveTo(revealEnd);
    await auction.finalizeAuction(id);
    await auction.connect(bob).claimNoWinnerRefund(id);
    expect(await auction.connect(bob).getMyRefund(id)).to.equal(ethers.parseEther("1"));
    await auction.connect(bob).withdrawRefund(id);
  });

  it("rejects revealing before commit closes and rejects a mismatched salt", async function () {
    const id = await createAuction();
    const created = await auction.getAuction(id);
    const value = ethers.parseEther("0.8");
    await moveTo(created.startAt);
    await commit(id, alice, value, "correct-salt", ethers.parseEther("1"));
    await expect(auction.connect(alice).revealBid(id, value, "correct-salt")).to.be.revertedWith("Not in reveal phase");
    const commitEnd = BigInt(created.startAt) + BigInt(created.commitDuration);
    await moveTo(commitEnd);
    await expect(auction.connect(alice).revealBid(id, value, "wrong-salt")).to.be.revertedWith("Value or salt does not match commitment");
    await auction.connect(alice).revealBid(id, value, "correct-salt");
  });

  it("blocks reentrancy attempts during refund withdrawal", async function () {
    const id = await createAuction();
    const created = await auction.getAuction(id);
    const commitEnd = BigInt(created.startAt) + BigInt(created.commitDuration);
    const Probe = await ethers.getContractFactory("ReentrancyProbe");
    const probe = await Probe.deploy(await auction.getAddress());
    await probe.waitForDeployment();
    await auction.grantRole(await auction.BIDDER_ROLE(), await probe.getAddress());
    const value = ethers.parseEther("0.2");
    const salt = "probe-secret";
    const hash = await commitHash(auction, id, await probe.getAddress(), value, salt);
    await moveTo(created.startAt);
    await probe.commit(id, hash, { value: ethers.parseEther("1") });
    await moveTo(commitEnd);
    await probe.reveal(id, value, salt);
    await probe.triggerWithdraw(id);
    expect(await probe.nestedAttempts()).to.equal(1n);
    expect(await probe.blockedNestedCalls()).to.equal(1n);
  });
});
