require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const { isAddress, getAddress, verifyMessage } = require("ethers");
const { createClient } = require("@supabase/supabase-js");

const app = express();
const PORT = Number(process.env.PORT || 4000);
const APP_ORIGIN = process.env.APP_ORIGIN || "http://localhost:5173";
const SIWE_DOMAIN = process.env.SIWE_DOMAIN || "localhost:5173";
const CHAIN_ID = Number(process.env.CHAIN_ID || 11155111);
const JWT_SECRET = process.env.JWT_SECRET || "";
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const SESSION_TTL = "30m";
const pendingChallenges = new Map();

if (JWT_SECRET.length < 32) {
  console.error("JWT_SECRET must be at least 32 characters. Copy backend/.env.example to backend/.env and set a strong random value.");
  process.exit(1);
}

const supabaseReady = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
const supabase = supabaseReady
  ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false }
    })
  : null;

app.disable("x-powered-by");
app.use(helmet());
app.use(cors({ origin: APP_ORIGIN, methods: ["GET", "POST", "PUT", "DELETE"], allowedHeaders: ["Content-Type", "Authorization"] }));
app.use(express.json({ limit: "16kb" }));
const authLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 30, standardHeaders: "draft-7", legacyHeaders: false });
app.use("/api/auth", authLimiter);
app.use("/api", rateLimit({ windowMs: 10 * 60 * 1000, limit: 300, standardHeaders: "draft-7", legacyHeaders: false }));

function normalizeAddress(value) {
  if (typeof value !== "string" || !isAddress(value)) return null;
  return getAddress(value).toLowerCase();
}
function makeSiweMessage(address, nonce) {
  const issuedAt = new Date().toISOString();
  const expirationTime = new Date(Date.now() + CHALLENGE_TTL_MS).toISOString();
  return `${SIWE_DOMAIN} wants you to sign in with your Ethereum account:\n${getAddress(address)}\n\nSign in to BlockBid. This signature does not send a transaction or move funds.\n\nURI: ${APP_ORIGIN}/login\nVersion: 1\nChain ID: ${CHAIN_ID}\nNonce: ${nonce}\nIssued At: ${issuedAt}\nExpiration Time: ${expirationTime}`;
}
function requireSession(req, res, next) {
  const header = req.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return res.status(401).json({ error: "Authentication required" });
  try {
    req.wallet = jwt.verify(token, JWT_SECRET, { issuer: "blockbid-api", audience: "blockbid-web" }).sub;
    return next();
  } catch {
    return res.status(401).json({ error: "Session expired or invalid" });
  }
}
function requireSupabase(res) {
  if (!supabase) {
    res.status(503).json({ error: "Supabase is not configured. Set backend/.env first." });
    return false;
  }
  return true;
}
function validateProfile(body) {
  const displayName = typeof body.display_name === "string" ? body.display_name.trim() : "";
  const bio = typeof body.bio === "string" ? body.bio.trim() : "";
  const avatarUrl = typeof body.avatar_url === "string" ? body.avatar_url.trim() : "";
  if (!displayName || displayName.length > 50) return { error: "Display name is required and must be at most 50 characters" };
  if (bio.length > 240) return { error: "Bio must be at most 240 characters" };
  if (avatarUrl) {
    try {
      const url = new URL(avatarUrl);
      if (!["http:", "https:"].includes(url.protocol)) return { error: "Avatar URL must use HTTP or HTTPS" };
    } catch { return { error: "Avatar URL is invalid" }; }
  }
  return { value: { display_name: displayName, bio, avatar_url: avatarUrl || null } };
}

app.get("/api/health", (_req, res) => res.json({ ok: true, service: "blockbid-api", chainId: CHAIN_ID, supabaseConfigured: supabaseReady }));

app.get("/api/auth/nonce", (req, res) => {
  const address = normalizeAddress(req.query.address);
  const chainId = Number(req.query.chainId);
  if (!address) return res.status(400).json({ error: "Invalid wallet address" });
  if (chainId !== CHAIN_ID) return res.status(400).json({ error: `Only chain ID ${CHAIN_ID} is supported` });
  // Jangan timpa challenge yang masih berlaku (mencegah orang lain mengganggu login korban).
  const existing = pendingChallenges.get(address);
  if (existing && existing.expiresAt > Date.now()) return res.json({ message: existing.message, expiresAt: new Date(existing.expiresAt).toISOString() });
  const nonce = crypto.randomBytes(16).toString("hex");
  const message = makeSiweMessage(address, nonce);
  pendingChallenges.set(address, { nonce, message, expiresAt: Date.now() + CHALLENGE_TTL_MS });
  // Bound memory if clients request many challenges.
  if (pendingChallenges.size > 10000) {
    for (const [key, item] of pendingChallenges) if (item.expiresAt < Date.now()) pendingChallenges.delete(key);
  }
  return res.json({ message, expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS).toISOString() });
});

app.post("/api/auth/verify", (req, res) => {
  const address = normalizeAddress(req.body.address);
  const { message, signature } = req.body;
  if (!address || typeof message !== "string" || typeof signature !== "string") {
    return res.status(400).json({ error: "Address, message and signature are required" });
  }
  const challenge = pendingChallenges.get(address);
  if (!challenge || challenge.expiresAt < Date.now()) {
    pendingChallenges.delete(address);
    return res.status(401).json({ error: "Challenge missing or expired. Request a new nonce." });
  }
  if (message !== challenge.message) return res.status(401).json({ error: "Signed message does not match the server challenge" });
  let recovered;
  try { recovered = verifyMessage(message, signature).toLowerCase(); }
  catch { return res.status(401).json({ error: "Invalid wallet signature" }); }
  if (recovered !== address) return res.status(401).json({ error: "Signature does not belong to the claimed wallet" });
  pendingChallenges.delete(address); // One-time nonce consumption prevents replay.
  const token = jwt.sign({ sub: address, chainId: CHAIN_ID }, JWT_SECRET, { expiresIn: SESSION_TTL, issuer: "blockbid-api", audience: "blockbid-web" });
  return res.json({ token, address, expiresIn: SESSION_TTL });
});

app.get("/api/profile", requireSession, async (req, res) => {
  if (!requireSupabase(res)) return;
  const { data, error } = await supabase.from("profiles").select("wallet_address,display_name,bio,avatar_url,created_at,updated_at").eq("wallet_address", req.wallet).maybeSingle();
  if (error) return res.status(500).json({ error: "Profile lookup failed" });
  return res.json({ profile: data || null });
});

app.post("/api/profile", requireSession, async (req, res) => {
  if (!requireSupabase(res)) return;
  const checked = validateProfile(req.body);
  if (checked.error) return res.status(400).json({ error: checked.error });
  const payload = { wallet_address: req.wallet, ...checked.value };
  const { data, error } = await supabase.from("profiles").insert(payload).select("wallet_address,display_name,bio,avatar_url,created_at,updated_at").single();
  if (error) return res.status(error.code === "23505" ? 409 : 500).json({ error: error.code === "23505" ? "Profile already exists; use Update" : "Profile creation failed" });
  return res.status(201).json({ profile: data });
});

app.put("/api/profile", requireSession, async (req, res) => {
  if (!requireSupabase(res)) return;
  const checked = validateProfile(req.body);
  if (checked.error) return res.status(400).json({ error: checked.error });
  const { data, error } = await supabase.from("profiles").update({ ...checked.value, updated_at: new Date().toISOString() }).eq("wallet_address", req.wallet).select("wallet_address,display_name,bio,avatar_url,created_at,updated_at").maybeSingle();
  if (error) return res.status(500).json({ error: "Profile update failed" });
  if (!data) return res.status(404).json({ error: "Profile not found; use Create first" });
  return res.json({ profile: data });
});

app.delete("/api/profile", requireSession, async (req, res) => {
  if (!requireSupabase(res)) return;
  const { error } = await supabase.from("profiles").delete().eq("wallet_address", req.wallet);
  if (error) return res.status(500).json({ error: "Profile deletion failed" });
  return res.status(204).end();
});

app.use((err, _req, res, _next) => {
  console.error(err);
  return res.status(500).json({ error: "Internal server error" });
});
app.listen(PORT, () => console.log(`BlockBid API listening at http://localhost:${PORT}`));
