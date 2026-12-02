import { useCallback, useEffect, useMemo, useState } from "react";
import { BrowserProvider, Contract, formatEther, parseEther, id, isAddress, AbiCoder, keccak256 } from "ethers";
import {
  ArrowDownToLine, ArrowRight, BadgeCheck, Bell, BookOpen, CheckCircle2,
  ChevronDown, CircleDollarSign, Clock3, ExternalLink, Eye, Gavel, KeyRound,
  LogOut, Plus, RefreshCw, Shield, ShieldCheck, Wallet, X, AlertTriangle
} from "lucide-react";
import deployment from "./generated/contract.json";

const API = import.meta.env.VITE_API_URL || "http://localhost:4000";
const CHAIN_ID = Number(import.meta.env.VITE_CHAIN_ID || 11155111);
const roles = ["ADMIN", "SELLER", "BIDDER", "VIEWER"];
const fmt = (v) => { try { return Number(formatEther(v)).toFixed(4); } catch { return "0.0000"; } };
const short = (v) => v ? `${v.slice(0, 6)}…${v.slice(-4)}` : "—";
const dateFieldDefault = () => {
  const d = new Date(Date.now() + 5 * 60 * 1000);
  d.setSeconds(0, 0);
  const offset = d.getTimezoneOffset();
  return new Date(d.getTime() - offset * 60000).toISOString().slice(0, 16);
};
const initialAuctionForm = () => ({ name: "", uri: "", reserve: "0.01", startAt: dateFieldDefault(), commitMin: "5", revealMin: "5" });
const phaseOf = (a, now) => {
  if (a.deleted) return "Deleted";
  if (a.cancelled) return "Cancelled";
  if (a.finalized) return "Ended";
  const start = Number(a.startAt);
  const commitEnd = start + Number(a.commitDuration);
  const revealEnd = commitEnd + Number(a.revealDuration);
  if (now < start) return "Scheduled";
  if (now < commitEnd) return "Commit";
  if (now < revealEnd) return "Reveal";
  return "Awaiting settlement";
};
const secretKey = (account, auctionId) => `blockbid:${CHAIN_ID}:${deployment.address.toLowerCase()}:${account.toLowerCase()}:${auctionId}`;

export default function App() {
  const [account, setAccount] = useState("");
  const [provider, setProvider] = useState(null);
  const [signer, setSigner] = useState(null);
  const [contract, setContract] = useState(null);
  const [roleState, setRoleState] = useState({});
  const [auctions, setAuctions] = useState([]);
  const [chainId, setChainId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ type: "info", text: "Connect MetaMask on Sepolia to get started." });
  const [now, setNow] = useState(Math.floor(Date.now() / 1000));
  const [token, setToken] = useState(sessionStorage.getItem("blockbid_token") || "");
  const [profile, setProfile] = useState(null);
  const [profileForm, setProfileForm] = useState({ display_name: "", bio: "", avatar_url: "" });
  const [auctionForm, setAuctionForm] = useState(initialAuctionForm);
  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState(initialAuctionForm);
  const [bidDrafts, setBidDrafts] = useState({});
  const [lastSecret, setLastSecret] = useState(null);
  const [adminAddress, setAdminAddress] = useState("");
  const [adminRole, setAdminRole] = useState("SELLER");

  const configured = Boolean(deployment.address && deployment.abi?.length);
  const etherscanAddress = configured ? `https://sepolia.etherscan.io/address/${deployment.address}` : "#";
  const signedIn = Boolean(token);
  const isAdmin = Boolean(roleState.ADMIN);
  const isSeller = Boolean(roleState.SELLER);
  const isBidder = Boolean(roleState.BIDDER);
  const isViewer = Boolean(roleState.VIEWER);

  const notify = (text, type = "info") => setMessage({ text, type });
  const clearSession = useCallback(() => {
    sessionStorage.removeItem("blockbid_token");
    setToken("");
    setProfile(null);
    setProfileForm({ display_name: "", bio: "", avatar_url: "" });
  }, []);

  const refreshRolesAndAuctions = useCallback(async (c, wallet) => {
    if (!c || !wallet) return;
    const roleIds = Object.fromEntries(roles.map((r) => [r, id(`${r}_ROLE`)]));
    const nextRoles = {};
    for (const r of roles) nextRoles[r] = await c.hasRole(roleIds[r], wallet);
    setRoleState(nextRoles);
    if (!nextRoles.VIEWER) {
      setAuctions([]);
      return;
    }
    const total = Number(await c.getAuctionCount());
    const upper = Math.min(total, 30);
    const list = [];
    for (let n = upper; n >= 1; n -= 1) {
      try { list.push(await c.getAuction(n)); } catch (e) { console.warn("Unable to load auction", n, e); }
    }
    setAuctions(list);
  }, []);

  const connectWallet = async () => {
    try {
      if (!window.ethereum) throw new Error("MetaMask was not detected. Install or unlock MetaMask first.");
      if (!configured) throw new Error("The contract has not been deployed yet. Follow the README deployment steps first.");
      setBusy(true);
      await window.ethereum.request({ method: "eth_requestAccounts" });
      let p = new BrowserProvider(window.ethereum);
      let network = await p.getNetwork();
      if (Number(network.chainId) !== CHAIN_ID) {
        await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0xaa36a7" }] });
        p = new BrowserProvider(window.ethereum);
        network = await p.getNetwork();
      }
      if (Number(network.chainId) !== CHAIN_ID) throw new Error("Please switch MetaMask to Ethereum Sepolia.");
      const s = await p.getSigner();
      const wallet = await s.getAddress();
      // A previous session token may belong to another wallet after a browser restart.
      // Require a fresh signature after every wallet connection to bind UI session to this account.
      clearSession();
      const c = new Contract(deployment.address, deployment.abi, s);
      setProvider(p); setSigner(s); setContract(c); setAccount(wallet); setChainId(Number(network.chainId));
      await refreshRolesAndAuctions(c, wallet);
      notify("Wallet connected to Ethereum Sepolia.", "success");
    } catch (e) { notify(e.shortMessage || e.message || "Wallet connection failed", "error"); }
    finally { setBusy(false); }
  };

  const refresh = async () => {
    if (!contract || !account) return;
    try { setBusy(true); await refreshRolesAndAuctions(contract, account); notify("On-chain state refreshed.", "success"); }
    catch (e) { notify(e.shortMessage || e.message || "Refresh failed", "error"); }
    finally { setBusy(false); }
  };

  useEffect(() => {
    const tick = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(tick);
  }, []);

  useEffect(() => {
    if (!window.ethereum) return undefined;
    const reset = () => { setAccount(""); setProvider(null); setSigner(null); setContract(null); setRoleState({}); setAuctions([]); clearSession(); notify("Wallet account or network changed. Connect again.", "info"); };
    window.ethereum.on?.("accountsChanged", reset);
    window.ethereum.on?.("chainChanged", reset);
    return () => {
      window.ethereum.removeListener?.("accountsChanged", reset);
      window.ethereum.removeListener?.("chainChanged", reset);
    };
  }, [clearSession]);

  const authenticate = async () => {
    try {
      if (!signer || !account) throw new Error("Connect your wallet first.");
      setBusy(true);
      const query = new URLSearchParams({ address: account, chainId: String(CHAIN_ID) });
      const challengeResponse = await fetch(`${API}/api/auth/nonce?${query}`);
      const challenge = await challengeResponse.json();
      if (!challengeResponse.ok) throw new Error(challenge.error || "Could not request a login challenge");
      const signature = await signer.signMessage(challenge.message);
      const verifyResponse = await fetch(`${API}/api/auth/verify`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: account, message: challenge.message, signature })
      });
      const result = await verifyResponse.json();
      if (!verifyResponse.ok) throw new Error(result.error || "Wallet signature verification failed");
      sessionStorage.setItem("blockbid_token", result.token);
      setToken(result.token);
      notify("Wallet signature verified. You are signed in.", "success");
    } catch (e) { notify(e.message || "Sign-in failed", "error"); }
    finally { setBusy(false); }
  };

  const apiRequest = useCallback(async (path, options = {}) => {
    const response = await fetch(`${API}${path}`, {
      ...options,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(options.headers || {}) }
    });
    if (response.status === 204) return null;
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "API request failed");
    return data;
  }, [token]);

  useEffect(() => {
    if (!token) return;
    let active = true;
    apiRequest("/api/profile").then((data) => {
      if (!active) return;
      setProfile(data.profile);
      if (data.profile) setProfileForm({ display_name: data.profile.display_name || "", bio: data.profile.bio || "", avatar_url: data.profile.avatar_url || "" });
    }).catch((e) => { if (active) notify(e.message, "error"); });
    return () => { active = false; };
  }, [token, apiRequest]);

  const runTx = async (work, successText) => {
    try {
      setBusy(true);
      const tx = await work();
      if (tx?.wait) await tx.wait();
      notify(successText, "success");
      if (contract && account) await refreshRolesAndAuctions(contract, account);
      return true;
    } catch (e) {
      notify(e.shortMessage || e.reason || e.message || "Transaction failed", "error");
      return false;
    } finally { setBusy(false); }
  };

  const registerRole = async (role) => {
    if (!contract) return;
    const method = role === "BIDDER" ? "registerAsBidder" : "registerAsViewer";
    await runTx(() => contract[method](), `Registered as ${role}.`);
  };

  const createAuction = async (e) => {
    e.preventDefault();
    if (!isSeller) return notify("Seller role is required.", "error");
    const start = Math.floor(new Date(auctionForm.startAt).getTime() / 1000);
    if (!Number.isFinite(start) || start < now + 60) return notify("Start time must be at least 60 seconds in the future.", "error");
    const ok = await runTx(() => contract.createAuction(
      auctionForm.name.trim(), auctionForm.uri.trim(), parseEther(auctionForm.reserve),
      start, Math.round(Number(auctionForm.commitMin) * 60), Math.round(Number(auctionForm.revealMin) * 60)
    ), "Auction created on Ethereum Sepolia.");
    if (ok) setAuctionForm(initialAuctionForm());
  };

  const beginEdit = (a) => {
    const start = new Date(Number(a.startAt) * 1000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    setEditingId(Number(a.id));
    setEditForm({ name: a.itemName, uri: a.metadataURI, reserve: fmt(a.reservePrice), startAt: start, commitMin: String(Number(a.commitDuration) / 60), revealMin: String(Number(a.revealDuration) / 60) });
  };
  const saveEdit = async (e) => {
    e.preventDefault();
    const start = Math.floor(new Date(editForm.startAt).getTime() / 1000);
    if (start < now + 60) return notify("Start time must be at least 60 seconds in the future.", "error");
    const ok = await runTx(() => contract.updateAuction(editingId, editForm.name.trim(), editForm.uri.trim(), parseEther(editForm.reserve), start, Math.round(Number(editForm.commitMin) * 60), Math.round(Number(editForm.revealMin) * 60)), "Auction updated on-chain.");
    if (ok) setEditingId(null);
  };

  const loadSecret = (auctionId) => {
    try { return JSON.parse(localStorage.getItem(secretKey(account, auctionId)) || "null"); }
    catch { return null; }
  };
  const commitBid = async (a) => {
    try {
      if (!isBidder) throw new Error("Register as Bidder first.");
      const d = bidDrafts[Number(a.id)] || {};
      if (!d.bid || !d.deposit) throw new Error("Enter both bid and deposit amounts.");
      const value = parseEther(d.bid);
      const deposit = parseEther(d.deposit);
      if (deposit < value || deposit < a.reservePrice) throw new Error("Deposit must be at least your bid and the reserve price.");
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      const salt = `0x${Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("")}`;
      // Dihitung lokal: bid + salt tidak pernah dikirim ke RPC sebelum reveal.
      const hash = keccak256(AbiCoder.defaultAbiCoder().encode(["uint256","address","uint256","string","uint256","address"], [BigInt(a.id), account, value, salt, BigInt(CHAIN_ID), deployment.address]));
      const backup = { chainId: CHAIN_ID, contract: deployment.address, account, auctionId: Number(a.id), valueWei: value.toString(), salt, createdAt: new Date().toISOString() };
      // Persist the secret before the transaction so a successful commit cannot race a browser crash.
      // If storage is unavailable, abort before broadcasting the commitment.
      localStorage.setItem(secretKey(account, Number(a.id)), JSON.stringify(backup));
      setLastSecret(backup);
      const ok = await runTx(() => contract.commitBid(a.id, hash, { value: deposit }), "Sealed bid committed. Export your reveal backup now.");
      if (ok) {
        setBidDrafts((old) => ({ ...old, [Number(a.id)]: { bid: "", deposit: "" } }));
      } else {
        localStorage.removeItem(secretKey(account, Number(a.id)));
        setLastSecret(null);
      }
    } catch (e) { notify(e.shortMessage || e.message, "error"); }
  };
  const exportSecret = (secret) => {
    if (!secret) return;
    const blob = new Blob([JSON.stringify(secret, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a"); link.href = url; link.download = `blockbid-reveal-${secret.auctionId}.json`; link.click();
    URL.revokeObjectURL(url);
  };
  const importSecret = async (event) => {
    try {
      const file = event.target.files?.[0]; if (!file) return;
      const secret = JSON.parse(await file.text());
      if (Number(secret.chainId) !== CHAIN_ID || secret.contract?.toLowerCase() !== deployment.address.toLowerCase() || secret.account?.toLowerCase() !== account.toLowerCase()) {
        throw new Error("Backup must match this wallet, contract and Sepolia network.");
      }
      localStorage.setItem(secretKey(account, secret.auctionId), JSON.stringify(secret));
      setLastSecret(secret); notify(`Reveal backup imported for auction #${secret.auctionId}.`, "success");
    } catch (e) { notify(e.message || "Could not import backup", "error"); }
    finally { event.target.value = ""; }
  };
  const revealBid = async (a) => {
    try {
      const secret = loadSecret(Number(a.id));
      if (!secret) throw new Error("No local reveal backup. Import your JSON backup first.");
      if (secret.account.toLowerCase() !== account.toLowerCase()) throw new Error("Backup belongs to another wallet.");
      await runTx(() => contract.revealBid(a.id, BigInt(secret.valueWei), secret.salt), `Bid for auction #${a.id} revealed.`);
    } catch (e) { notify(e.shortMessage || e.message, "error"); }
  };
  const handleClaimNoWinner = async (a) => runTx(() => contract.claimNoWinnerRefund(a.id), "No-winner refund credited. Withdraw it from the same card.");

  const saveProfile = async (e) => {
    e.preventDefault();
    try {
      const data = await apiRequest("/api/profile", { method: profile ? "PUT" : "POST", body: JSON.stringify(profileForm) });
      setProfile(data.profile); notify(profile ? "Profile updated off-chain." : "Profile created off-chain.", "success");
    } catch (e) { notify(e.message, "error"); }
  };
  const deleteProfile = async () => {
    try { await apiRequest("/api/profile", { method: "DELETE" }); setProfile(null); setProfileForm({ display_name: "", bio: "", avatar_url: "" }); notify("Profile deleted from Supabase.", "success"); }
    catch (e) { notify(e.message, "error"); }
  };
  const adminRoleChange = async (revoke = false) => {
    if (!isAddress(adminAddress)) return notify("Enter a valid wallet address.", "error");
    const roleId = id(`${adminRole}_ROLE`);
    await runTx(() => contract[revoke ? "revokeRole" : "grantRole"](roleId, adminAddress), `${adminRole} role ${revoke ? "revoked" : "granted"}.`);
  };

  const visibleAuctions = useMemo(() => auctions.filter((a) => !a.deleted), [auctions]);

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#top"><span className="brand-icon"><Gavel size={19}/></span><span>block<span>bid</span></span></a>
        <nav><a href="#market">Marketplace</a><a href="#how">How it works</a><a href="#profile">My profile</a></nav>
        <div className="top-actions">
          {account ? <div className="wallet-chip"><span className="online-dot"/>{short(account)} <small>Sepolia</small></div> : null}
          <button className="btn btn-primary btn-small" onClick={account ? refresh : connectWallet} disabled={busy || !configured}>
            {busy ? <RefreshCw size={15} className="spin"/> : <Wallet size={15}/>} {account ? "Refresh" : "Connect wallet"}
          </button>
        </div>
      </header>

      <main id="top">
        <section className="hero wrap">
          <div className="hero-copy">
            <div className="eyebrow"><span/> DECENTRALIZED AUCTION PROTOCOL <span className="eyebrow-line"/></div>
            <h1>Make your bid.<br/><em>Keep it private.</em></h1>
            <p className="hero-lead">A sealed-bid marketplace where Ethereum smart contracts enforce the rules, protect the bidding window, and settle the result transparently.</p>
            <div className="hero-buttons"><a href="#market" className="btn btn-primary">Explore auctions <ArrowRight size={16}/></a><a href="#how" className="text-link">How BlockBid works <ArrowDownToLine size={15}/></a></div>
            <div className="hero-stats"><div><strong>4</strong><span>Access roles</span></div><div><strong>2</strong><span>Data layers</span></div><div><strong>1</strong><span>Transparent ledger</span></div></div>
          </div>
          <div className="hero-visual">
            <div className="visual-glow"/>
            <div className="auction-ticket">
              <div className="ticket-top"><span>LIVE CONTRACT VIEW</span><span className="tag-sepolia">SEPOLIA TESTNET</span></div>
              <div className="ticket-art"><div className="art-ring ring-one"/><div className="art-ring ring-two"/><div className="art-gavel"><Gavel size={70} strokeWidth={1.15}/></div><div className="art-label">SEALED BID / 01</div></div>
              <div className="ticket-data"><div><small>COMMITMENT</small><strong>0x8fa2...c491</strong></div><div><small>PHASE</small><strong className="green-text">{account ? (isViewer ? "CONNECTED" : "REGISTER VIEWER") : "AWAITING WALLET"}</strong></div></div>
              <div className="ticket-bottom"><span><ShieldCheck size={14}/> RULES ENFORCED ON-CHAIN</span><span>ETH ↗</span></div>
            </div>
            <div className="floating-card floating-top"><span className="float-icon"><KeyRound size={15}/></span><div><b>Commit–Reveal</b><small>Bid value hidden until reveal</small></div></div>
            <div className="floating-card floating-bottom"><span className="float-icon"><BadgeCheck size={15}/></span><div><b>Auditable settlement</b><small>Public transaction history</small></div></div>
          </div>
        </section>

        <section className="status-strip wrap">
          <div className={`notice ${message.type}`}><span className="notice-icon">{message.type === "error" ? <AlertTriangle size={16}/> : message.type === "success" ? <CheckCircle2 size={16}/> : <Bell size={16}/>}</span><span>{message.text}</span></div>
          <div className="contract-link">{configured ? <a href={etherscanAddress} target="_blank" rel="noreferrer">Contract on Etherscan <ExternalLink size={13}/></a> : <span>Deploy contract to activate app</span>}</div>
        </section>

        {!configured && <section className="wrap setup-banner"><div><b>Contract not deployed yet</b><p>Compile and deploy the Solidity contract to Sepolia. The deploy script fills the frontend contract configuration automatically.</p></div><code>npm run compile → npm run deploy:sepolia</code></section>}

        <section id="market" className="section wrap">
          <div className="section-heading"><div><div className="eyebrow">01 / MARKETPLACE</div><h2>Discover <em>sealed auctions.</em></h2><p>Browse live listings. Join the commit phase to submit a sealed bid.</p></div><button className="btn btn-outline" onClick={refresh} disabled={!contract || busy}><RefreshCw size={15}/> Sync chain</button></div>
          {account && !isViewer && <div className="role-gate"><Eye size={18}/><div><b>Viewer access is required to load on-chain listings.</b><span>Register your wallet as a Viewer. This is an application-level read gate, not blockchain data privacy.</span></div><button className="btn btn-dark btn-small" onClick={() => registerRole("VIEWER")} disabled={busy}>Register Viewer</button></div>}
          {account && !isBidder && <div className="role-gate compact"><Gavel size={18}/><div><b>Want to place a bid?</b><span>Register as Bidder first. No funds move during registration.</span></div><button className="btn btn-dark btn-small" onClick={() => registerRole("BIDDER")} disabled={busy}>Register Bidder</button></div>}
          {isViewer && visibleAuctions.length === 0 && <div className="empty-state"><div className="empty-icon"><Gavel size={24}/></div><b>No auctions to display yet</b><span>When a seller publishes a listing, it will appear here.</span></div>}
          <div className="auction-grid">
            {isViewer && visibleAuctions.map((a) => {
              const idNum = Number(a.id); const phase = phaseOf(a, now); const mine = a.seller.toLowerCase() === account.toLowerCase();
              const secret = account ? loadSecret(idNum) : null;
              const draft = bidDrafts[idNum] || { bid: "", deposit: "" };
              const active = !["Deleted", "Cancelled", "Ended"].includes(phase);
              return <article className="auction-card" key={idNum}>
                <div className="card-image"><div className="card-image-pattern"><span>BB / {String(idNum).padStart(3, "0")}</span><Gavel size={42} strokeWidth={1.1}/><small>SEALED AUCTION ITEM</small></div><span className={`phase-pill ${phase.toLowerCase().replaceAll(" ", "-")}`}>{phase}</span></div>
                <div className="card-body">
                  <div className="card-overline"><span>AUCTION #{idNum}</span><span>{mine ? "YOUR LISTING" : short(a.seller)}</span></div>
                  <h3>{a.itemName}</h3>
                  <a className="metadata-link" href={a.metadataURI || undefined} target="_blank" rel="noreferrer">{a.metadataURI ? "View item details ↗" : "No external metadata"}</a>
                  <div className="card-metrics"><div><small>RESERVE PRICE</small><b>{fmt(a.reservePrice)} ETH</b></div><div><small>HIGHEST BID</small><b>{fmt(a.highestBid)} ETH</b></div></div>
                  <div className="time-line"><Clock3 size={14}/><span>Starts {new Date(Number(a.startAt) * 1000).toLocaleString()}</span></div>
                  <div className="card-footer"><span>{Number(a.bidderCount)} bidder{Number(a.bidderCount) === 1 ? "" : "s"}</span><span>{a.highestBidder !== "0x0000000000000000000000000000000000000000" ? `Leader ${short(a.highestBidder)}` : "No valid bid yet"}</span></div>
                  {active && isSeller && mine && phase === "Scheduled" && <div className="seller-actions"><button className="btn btn-outline btn-small" onClick={() => beginEdit(a)}>Edit listing</button><button className="btn btn-danger-ghost btn-small" onClick={() => runTx(() => contract.deleteAuction(idNum), "Auction soft-deleted on-chain.")}>Delete</button></div>}
                  {phase === "Commit" && isBidder && <div className="bid-panel"><b>Place a sealed bid</b><div className="input-row"><label>Bid (ETH)<input value={draft.bid} onChange={(e) => setBidDrafts((old) => ({ ...old, [idNum]: { ...draft, bid: e.target.value } }))} placeholder="0.10" inputMode="decimal"/></label><label>Deposit (ETH)<input value={draft.deposit} onChange={(e) => setBidDrafts((old) => ({ ...old, [idNum]: { ...draft, deposit: e.target.value } }))} placeholder="0.20" inputMode="decimal"/></label></div><button className="btn btn-primary full" onClick={() => commitBid(a)} disabled={busy}>Commit sealed bid <ArrowRight size={15}/></button><small>Deposit and commitment are visible on-chain; the bid value is not included in the transaction data.</small></div>}
                  {phase === "Reveal" && isBidder && <div className="bid-panel"><b>Reveal your bid</b>{secret ? <><span className="secret-found"><ShieldCheck size={14}/> Local reveal backup found</span><button className="btn btn-primary full" onClick={() => revealBid(a)} disabled={busy}>Reveal saved bid <ArrowRight size={15}/></button><button className="text-link small-link" onClick={() => exportSecret(secret)}><ArrowDownToLine size={13}/> Export reveal backup</button></> : <span className="warning-text">No reveal backup found. Import your backup below before the reveal deadline.</span>}</div>}
                  {phase === "Awaiting settlement" && <button className="btn btn-outline full" onClick={() => runTx(() => contract.finalizeAuction(idNum), "Auction finalized.")} disabled={busy}>Finalize auction</button>}
                  {phase === "Ended" && <div className="ended-panel">Winner: {a.highestBidder === "0x0000000000000000000000000000000000000000" ? "No valid bid" : short(a.highestBidder)}</div>}
                  {isBidder && a.finalized && a.highestBidder === "0x0000000000000000000000000000000000000000" && <button className="btn btn-outline full" onClick={() => handleClaimNoWinner(a)}>Claim no-winner deposit refund</button>}
                  {isBidder && <button className="text-link small-link" onClick={() => runTx(() => contract.withdrawRefund(idNum), "Refund withdrawn to your wallet.")}>Withdraw my refund ↗</button>}
                  {mine && a.finalized && <button className="text-link small-link" onClick={() => runTx(() => contract.withdrawSellerProceeds(idNum), "Seller proceeds withdrawn.")}>Withdraw seller proceeds ↗</button>}
                </div>
              </article>;
            })}
          </div>
          {account && isBidder && <div className="backup-tools"><div><b>Reveal backup manager</b><span>Save your bid secret offline. It contains the bid value and salt; do not share it.</span></div><label className="btn btn-outline btn-small upload-button"><ArrowDownToLine size={14}/> Import backup<input type="file" accept="application/json,.json" onChange={importSecret}/></label>{lastSecret && <button className="btn btn-outline btn-small" onClick={() => exportSecret(lastSecret)}>Export latest</button>}</div>}
        </section>

        {isSeller && <section className="section wrap split-section">
          <div><div className="eyebrow">02 / SELLER STUDIO</div><h2>Create a new <em>auction.</em></h2><p>Only wallets holding Seller role can publish listings. Auction timing and reserve price are enforced by the smart contract.</p><div className="feature-note"><ShieldCheck size={18}/><span><b>On-chain listing</b><small>Listing metadata and auction rules are written to Ethereum Sepolia.</small></span></div></div>
          <form className="form-card" onSubmit={createAuction}>
            <div className="form-title"><Plus size={18}/><b>New auction listing</b></div>
            <label>Item name<input required maxLength="80" value={auctionForm.name} onChange={(e) => setAuctionForm({ ...auctionForm, name: e.target.value })} placeholder="e.g. Vintage Camera"/></label>
            <label>Metadata URI <span className="label-hint">optional</span><input maxLength="512" value={auctionForm.uri} onChange={(e) => setAuctionForm({ ...auctionForm, uri: e.target.value })} placeholder="https://... or ipfs://..."/></label>
            <label>Reserve price (ETH)<input required type="number" min="0.000000000000000001" step="any" value={auctionForm.reserve} onChange={(e) => setAuctionForm({ ...auctionForm, reserve: e.target.value })}/></label>
            <label>Start date & time<input required type="datetime-local" value={auctionForm.startAt} onChange={(e) => setAuctionForm({ ...auctionForm, startAt: e.target.value })}/></label>
            <div className="input-row"><label>Commit duration (minutes)<input type="number" min="1" max="43200" required value={auctionForm.commitMin} onChange={(e) => setAuctionForm({ ...auctionForm, commitMin: e.target.value })}/></label><label>Reveal duration (minutes)<input type="number" min="1" max="43200" required value={auctionForm.revealMin} onChange={(e) => setAuctionForm({ ...auctionForm, revealMin: e.target.value })}/></label></div>
            <button className="btn btn-primary full" disabled={busy}>Create auction on-chain <ArrowRight size={16}/></button>
          </form>
        </section>}

        {editingId && <div className="modal-backdrop"><form className="form-card edit-modal" onSubmit={saveEdit}><div className="form-title"><b>Edit auction #{editingId}</b><button type="button" className="icon-button" onClick={() => setEditingId(null)}><X size={18}/></button></div><label>Item name<input required value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}/></label><label>Metadata URI<input value={editForm.uri} onChange={(e) => setEditForm({ ...editForm, uri: e.target.value })}/></label><label>Reserve price (ETH)<input required value={editForm.reserve} onChange={(e) => setEditForm({ ...editForm, reserve: e.target.value })}/></label><label>Start date & time<input type="datetime-local" required value={editForm.startAt} onChange={(e) => setEditForm({ ...editForm, startAt: e.target.value })}/></label><div className="input-row"><label>Commit min<input type="number" min="1" value={editForm.commitMin} onChange={(e) => setEditForm({ ...editForm, commitMin: e.target.value })}/></label><label>Reveal min<input type="number" min="1" value={editForm.revealMin} onChange={(e) => setEditForm({ ...editForm, revealMin: e.target.value })}/></label></div><button className="btn btn-primary full" disabled={busy}>Save on-chain changes</button></form></div>}

        <section id="how" className="section process-section"><div className="wrap"><div className="eyebrow">03 / HOW IT WORKS</div><h2>Four steps. <em>One fair process.</em></h2><div className="process-grid"><div><span>01</span><KeyRound size={23}/><b>Commit</b><p>Bidder sends a hash commitment with an ETH deposit. The bid amount is not in the transaction input.</p></div><div><span>02</span><Eye size={23}/><b>Reveal</b><p>After the commit window ends, bidder reveals the value and secret salt for on-chain verification.</p></div><div><span>03</span><Gavel size={23}/><b>Settle</b><p>After reveal closes, anyone can finalize. The contract records the winner and credits seller proceeds.</p></div><div><span>04</span><CircleDollarSign size={23}/><b>Withdraw</b><p>Refunds and seller proceeds use pull payments, so recipients withdraw their own ETH.</p></div></div></div></section>

        <section className="section wrap roles-section"><div className="section-heading"><div><div className="eyebrow">04 / ACCESS MODEL</div><h2>Clear roles. <em>On-chain checks.</em></h2><p>Permissions are enforced by the smart contract for write operations.</p></div></div><div className="role-cards"><div><Shield size={21}/><b>Admin</b><p>Grant and revoke Seller, Bidder and Viewer roles.</p><span>{isAdmin ? "YOUR ROLE" : "ROLE-GATED"}</span></div><div><Gavel size={21}/><b>Seller</b><p>Create, update and soft-delete eligible listings; withdraw proceeds.</p><span>{isSeller ? "YOUR ROLE" : "ROLE-GATED"}</span></div><div><CircleDollarSign size={21}/><b>Bidder</b><p>Commit, reveal, claim refunds and withdraw balances.</p><span>{isBidder ? "YOUR ROLE" : "ROLE-GATED"}</span></div><div><Eye size={21}/><b>Viewer</b><p>Use dApp helper functions to read auction listings.</p><span>{isViewer ? "YOUR ROLE" : "ROLE-GATED"}</span></div></div></section>

        {isAdmin && <section className="section wrap admin-section"><div className="form-card admin-card"><div className="form-title"><ShieldCheck size={18}/><b>Admin Console · Role management</b></div><p>Only the Admin role can grant or revoke application roles. Use a valid wallet address.</p><label>Wallet address<input value={adminAddress} onChange={(e) => setAdminAddress(e.target.value)} placeholder="0x..."/></label><label>Role<select value={adminRole} onChange={(e) => setAdminRole(e.target.value)}>{roles.filter((r) => r !== "ADMIN").map((r) => <option value={r} key={r}>{r}</option>)}</select></label><div className="input-row"><button className="btn btn-primary" onClick={() => adminRoleChange(false)} disabled={busy}>Grant role</button><button className="btn btn-outline" onClick={() => adminRoleChange(true)} disabled={busy}>Revoke role</button></div></div></section>}

        <section id="profile" className="section wrap profile-section"><div><div className="eyebrow">05 / OFF-CHAIN PROFILE</div><h2>Your wallet. <em>Your profile.</em></h2><p>Sign a one-time wallet message to authenticate. Personal profile fields are stored in Supabase through the backend API, not on the blockchain.</p><div className="profile-data-note"><BookOpen size={18}/><span><b>Off-chain CRUD</b><small>Create, read, update and delete your user profile after wallet-signature authentication.</small></span></div></div><div className="form-card" >
          {!account ? <div className="auth-empty"><Wallet size={26}/><b>Connect wallet to continue</b><span>Your wallet address is your account identifier.</span></div> : !signedIn ? <div className="auth-empty"><KeyRound size={26}/><b>Authenticate with your wallet</b><span>Signing this message does not create an on-chain transaction.</span><button className="btn btn-primary full" onClick={authenticate} disabled={busy}>Sign in with Ethereum</button></div> : <><div className="form-title"><BadgeCheck size={18}/><b>Authenticated profile</b><button className="logout-button" onClick={clearSession}><LogOut size={14}/> Sign out</button></div><label>Display name<input required maxLength="50" value={profileForm.display_name} onChange={(e) => setProfileForm({ ...profileForm, display_name: e.target.value })} placeholder="Your name"/></label><label>Bio<textarea maxLength="240" rows="3" value={profileForm.bio} onChange={(e) => setProfileForm({ ...profileForm, bio: e.target.value })} placeholder="A short profile description"/></label><label>Avatar URL<input value={profileForm.avatar_url} onChange={(e) => setProfileForm({ ...profileForm, avatar_url: e.target.value })} placeholder="https://..."/></label><div className="input-row"><button className="btn btn-primary" onClick={saveProfile}>{profile ? "Update profile" : "Create profile"}</button>{profile && <button className="btn btn-danger-ghost" onClick={deleteProfile}>Delete</button>}</div><small className="muted">Wallet: {short(account)} · Session expires in 30 minutes.</small></>}
        </div></section>

        <section className="section wrap faq-section"><div className="eyebrow">06 / IMPORTANT NOTES</div><h2>Understand the <em>trade-offs.</em></h2><div className="faq-grid"><div><b>Is the bid completely private?</b><p>No. The commit transaction hides the bid value in ordinary calldata, but the deposit, bidder address, timing, and commitment are public. Revealed bids become public after reveal.</p></div><div><b>Can blockchain data be deleted?</b><p>No. Delete in BlockBid is a soft-delete flag permitted only before start and before any bids. Old transactions and logs remain visible.</p></div><div><b>What if the reveal file is lost?</b><p>The bidder may be unable to reveal. Export the unencrypted JSON backup immediately and store it offline securely.</p></div><div><b>Is this production-ready?</b><p>No. It is an educational testnet project. It needs independent review, monitoring, stronger secret handling and hardened production authentication before real funds are used.</p></div></div></section>
      </main>
      <footer className="footer"><div className="wrap footer-inner"><a className="brand" href="#top"><span className="brand-icon"><Gavel size={17}/></span><span>block<span>bid</span></span></a><span>COMP6873001 · Blockchain Fundamental</span><span>Ethereum Sepolia · Testnet only</span></div></footer>
    </div>
  );
}
