import "dotenv/config";
import express from "express";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { Connection, PublicKey } from "@solana/web3.js";
import { BorshAccountsCoder } from "@coral-xyz/anchor";

const serverDirectory = dirname(fileURLToPath(import.meta.url));
const projectDirectory = resolve(serverDirectory, "..");
const defaultIdlPath = join(projectDirectory, "program", "target", "idl", "foodbridge.json");
const DEVNET_GENESIS_HASH = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1";
const WORK_TYPES = new Set(["Manual labour", "Skilled work", "Either manual or skilled work"]);
const MAX_RATE_WINDOW = 60_000;
const MAX_WRITES_PER_WINDOW = 20;

function hashToken(token) {
  return createHash("sha256").update(token).digest();
}

function readProfileInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw Object.assign(new Error("Send a JSON object containing the worker profile."), { status: 400 });
  }
  const fields = {
    displayName: [body.displayName, 40],
    workType: [body.workType, 40],
    skills: [body.skills, 100],
    experience: [body.experience, 240],
    availability: [body.availability, 100],
    location: [body.location, 40]
  };
  const profile = {};

  for (const [field, [value, maxLength]] of Object.entries(fields)) {
    if (typeof value !== "string" || !value.trim() || value.trim().length > maxLength) {
      throw Object.assign(new Error(`${field} is required and must be at most ${maxLength} characters.`), { status: 400 });
    }
    profile[field] = value.trim();
  }

  if (!WORK_TYPES.has(profile.workType)) {
    throw Object.assign(new Error("Choose a supported work type."), { status: 400 });
  }

  if (body.contact !== undefined && typeof body.contact !== "string") {
    throw Object.assign(new Error("Contact must be a phone number string."), { status: 400 });
  }
  const contact = typeof body.contact === "string" ? body.contact.trim() : "";
  const contactConsent = body.contactConsent === true;
  if (contact && (!/^[+0-9\s()-]{7,20}$/.test(contact) || contact.replace(/\D/g, "").length < 7 || contact.replace(/\D/g, "").length > 15)) {
    throw Object.assign(new Error("Enter a valid phone number or leave the contact field blank."), { status: 400 });
  }
  if (contact && !contactConsent) {
    throw Object.assign(new Error("Contact sharing requires explicit consent."), { status: 400 });
  }

  return { ...profile, contact: contactConsent ? contact : "", contactConsent };
}

function publicProfile(row) {
  return {
    id: row.id,
    displayName: row.display_name,
    workType: row.work_type,
    skills: row.skills,
    experience: row.experience,
    availability: row.availability,
    location: row.location,
    contact: row.contact_consent ? row.contact : "",
    createdAt: row.created_at
  };
}

function loadConfiguredProgramId() {
  const value = process.env.FOODBRIDGE_PROGRAM_ID?.trim();
  if (!value) return "";
  try {
    return new PublicKey(value).toBase58();
  } catch {
    throw Object.assign(new Error("FOODBRIDGE_PROGRAM_ID is not a valid Solana public key."), { status: 503 });
  }
}

export function createApp(options = {}) {
  const app = express();
  const databasePath = options.databasePath || process.env.DATABASE_PATH || join(serverDirectory, "data", "foodbridge.sqlite");
  if (databasePath !== ":memory:") mkdirSync(dirname(resolve(databasePath)), { recursive: true });
  const database = new DatabaseSync(databasePath);
  const rpcEndpoint = options.rpcEndpoint || process.env.SOLANA_RPC_ENDPOINT || "https://api.devnet.solana.com";
  const idlPath = options.idlPath || defaultIdlPath;
  const writeRates = new Map();

  database.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS work_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      display_name TEXT NOT NULL,
      work_type TEXT NOT NULL,
      skills TEXT NOT NULL,
      experience TEXT NOT NULL,
      availability TEXT NOT NULL,
      location TEXT NOT NULL,
      contact TEXT NOT NULL DEFAULT '',
      contact_consent INTEGER NOT NULL DEFAULT 0,
      deletion_token_hash BLOB NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS work_profiles_location_idx ON work_profiles(location);
  `);

  app.disable("x-powered-by");
  app.use((req, res, next) => {
    res.set({
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "X-Frame-Options": "DENY"
    });
    if (req.path.startsWith("/api/")) res.set("Cache-Control", "no-store");
    next();
  });
  app.use(express.json({ limit: "10kb", strict: true }));

  function allowWrite(req, res, next) {
    const now = Date.now();
    const ip = req.ip || req.socket.remoteAddress || "unknown";
    let rate = writeRates.get(ip);
    if (!rate || now - rate.startedAt >= MAX_RATE_WINDOW) {
      rate = { startedAt: now, count: 0 };
      writeRates.set(ip, rate);
    }
    if (rate.count >= MAX_WRITES_PER_WINDOW) {
      res.status(429).json({ error: "Too many profile changes. Try again in a minute." });
      return;
    }
    rate.count += 1;
    next();
  }

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "foodbridge-api" });
  });

  app.get("/api/solana/config", (_req, res, next) => {
    try {
      const network = process.env.SOLANA_NETWORK || "devnet";
      if (network !== "devnet") {
        res.status(500).json({ error: "This prototype is restricted to Solana Devnet." });
        return;
      }
      const programId = options.programId ?? loadConfiguredProgramId();
      res.json({
        network,
        rpcEndpoint,
        programId,
        idlLocation: "/api/solana/idl",
        configured: Boolean(programId)
      });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/solana/status", async (_req, res, next) => {
    try {
      const connection = new Connection(rpcEndpoint, "confirmed");
      const genesisHash = await connection.getGenesisHash();
      if (genesisHash !== DEVNET_GENESIS_HASH) {
        res.status(503).json({ error: "The configured RPC endpoint is not Solana Devnet." });
        return;
      }
      const programId = options.programId ?? loadConfiguredProgramId();
      res.json({ network: "devnet", rpc: "connected", programConfigured: Boolean(programId) });
    } catch (error) {
      res.status(503).json({ error: `Could not verify Solana Devnet RPC: ${error.message}` });
    }
  });

  app.get("/api/solana/idl", (_req, res, next) => {
    try {
      const programId = options.programId ?? loadConfiguredProgramId();
      if (!programId) {
        res.status(503).json({ error: "Set FOODBRIDGE_PROGRAM_ID after deploying the program to Devnet." });
        return;
      }
      const idl = JSON.parse(readFileSync(idlPath, "utf8"));
      if (idl.address !== programId) {
        res.status(409).json({ error: "Generated IDL address does not match FOODBRIDGE_PROGRAM_ID. Rebuild the program and sync the IDL." });
        return;
      }
      res.json(idl);
    } catch (error) {
      if (error.code === "ENOENT") {
        res.status(503).json({ error: "Anchor IDL is missing. Run anchor build after configuring the real Devnet program ID." });
        return;
      }
      next(error);
    }
  });

  app.get("/api/solana/campaigns", async (_req, res, next) => {
    try {
      const programId = options.programId ?? loadConfiguredProgramId();
      if (!programId) {
        res.status(503).json({ error: "Solana program is not configured. Set FOODBRIDGE_PROGRAM_ID after Devnet deployment." });
        return;
      }
      const idl = JSON.parse(readFileSync(idlPath, "utf8"));
      if (idl.address !== programId) {
        res.status(409).json({ error: "Generated IDL address does not match FOODBRIDGE_PROGRAM_ID." });
        return;
      }
      const connection = new Connection(rpcEndpoint, "confirmed");
      const genesisHash = await connection.getGenesisHash();
      if (genesisHash !== DEVNET_GENESIS_HASH) {
        res.status(503).json({ error: "The configured RPC endpoint is not Solana Devnet." });
        return;
      }
      const coder = new BorshAccountsCoder(idl);
      const accounts = await connection.getProgramAccounts(new PublicKey(programId), { commitment: "confirmed" });
      const campaigns = accounts.map(({ pubkey, account }) => {
        const value = coder.decode("campaign", account.data);
        return {
          address: pubkey.toBase58(),
          creator: value.creator.toBase58(),
          treasury: value.treasury.toBase58(),
          campaignId: value.campaignId.toString(),
          title: value.title,
          location: value.location,
          description: value.description,
          targetLamports: value.targetLamports.toString(),
          totalContributed: value.totalContributed.toString(),
          packagesDistributed: value.packagesDistributed,
          contributionCount: value.contributionCount,
          active: value.active
        };
      });
      res.json({ network: "devnet", campaigns });
    } catch (error) {
      res.status(503).json({ error: `Could not read campaign accounts: ${error.message}` });
    }
  });

  app.get("/api/workers", (req, res) => {
    const filters = [];
    const values = [];
    if (req.query.workType !== undefined && (typeof req.query.workType !== "string" || !WORK_TYPES.has(req.query.workType))) {
      res.status(400).json({ error: "Unsupported work type filter." });
      return;
    }
    if (typeof req.query.workType === "string") {
      filters.push("work_type = ?");
      values.push(req.query.workType);
    }
    if (req.query.location !== undefined && typeof req.query.location !== "string") {
      res.status(400).json({ error: "Location filter must be a string." });
      return;
    }
    if (typeof req.query.location === "string" && req.query.location.trim()) {
      filters.push("location LIKE ?");
      values.push(`%${req.query.location.trim().slice(0, 40)}%`);
    }
    const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
    const rows = database.prepare(`SELECT * FROM work_profiles ${where} ORDER BY id DESC LIMIT 100`).all(...values);
    res.json({ workers: rows.map(publicProfile) });
  });

  app.post("/api/workers", allowWrite, (req, res, next) => {
    try {
      const profile = readProfileInput(req.body);
      const deleteToken = randomBytes(32).toString("base64url");
      const result = database.prepare(`
        INSERT INTO work_profiles (
          display_name, work_type, skills, experience, availability, location,
          contact, contact_consent, deletion_token_hash
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        profile.displayName,
        profile.workType,
        profile.skills,
        profile.experience,
        profile.availability,
        profile.location,
        profile.contact,
        profile.contactConsent ? 1 : 0,
        hashToken(deleteToken)
      );
      const row = database.prepare("SELECT * FROM work_profiles WHERE id = ?").get(Number(result.lastInsertRowid));
      res.status(201).json({ worker: publicProfile(row), deleteToken });
    } catch (error) {
      next(error);
    }
  });

  app.delete("/api/workers/:id", allowWrite, (req, res, next) => {
    try {
      if (!/^[1-9]\d*$/.test(req.params.id)) {
        res.status(400).json({ error: "Worker profile ID is invalid." });
        return;
      }
      const provided = req.get("X-Profile-Delete-Token") || "";
      const row = database.prepare("SELECT deletion_token_hash FROM work_profiles WHERE id = ?").get(Number(req.params.id));
      if (!row || !provided) {
        res.status(404).json({ error: "Profile not found or deletion token is invalid." });
        return;
      }
      const actualHash = hashToken(provided);
      if (actualHash.length !== row.deletion_token_hash.length || !timingSafeEqual(actualHash, row.deletion_token_hash)) {
        res.status(404).json({ error: "Profile not found or deletion token is invalid." });
        return;
      }
      database.prepare("DELETE FROM work_profiles WHERE id = ?").run(Number(req.params.id));
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  });

  app.get("/", (_req, res) => res.sendFile(join(projectDirectory, "index.html")));
  for (const directory of ["assets", "css", "js", "docs"]) {
    app.use(`/${directory}`, express.static(join(projectDirectory, directory), { dotfiles: "deny", index: false }));
  }

  app.use((_req, res) => res.status(404).json({ error: "Route not found." }));
  app.use((error, _req, res, _next) => {
    const status = Number.isInteger(error.status) ? error.status : 500;
    res.status(status).json({ error: status === 500 ? "The server could not complete the request." : error.message });
  });

  app.locals.closeDatabase = () => database.close();
  return app;
}

const isMainModule = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMainModule) {
  const app = createApp();
  const port = Number(process.env.PORT || 3000);
  app.listen(port, () => {
    console.log(`FOODBRIDGE server listening at http://localhost:${port}`);
  });
}
