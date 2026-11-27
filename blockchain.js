import { backendUnavailableMessage, parseApiJson } from "./utils.js";
import { CONFIG } from "./config.js";

export class BlockchainClient {
  constructor(wallet) {
    this.wallet = wallet;
    this.connection = null;
    this.program = null;
    this.anchor = null;
    this.web3 = null;
    this.configLoaded = false;
  }

  async loadConfiguration() {
    if (this.configLoaded) return CONFIG;
    let response;
    try {
      response = await fetch("/api/solana/config");
    } catch {
      throw new Error(backendUnavailableMessage());
    }
    const config = await parseApiJson(response);
    if (!response.ok) throw new Error(config.error || "Could not load Solana configuration.");
    if (config.network !== "devnet") throw new Error("FOODBRIDGE transactions are restricted to Solana Devnet.");
    Object.assign(CONFIG, config);
    this.configLoaded = true;
    return CONFIG;
  }

  isConfigured() {
    return Boolean(CONFIG.programId);
  }

  async initialize() {
    await this.loadConfiguration();
    if (!this.isConfigured()) {
      throw new Error("Solana setup is incomplete: deploy the Anchor program to Devnet and set FOODBRIDGE_PROGRAM_ID.");
    }
    if (!this.wallet.provider) throw new Error("Connect a Phantom wallet on Solana Devnet first.");
    if (this.program) return;

    const statusResponse = await fetch("/api/solana/status");
    const status = await parseApiJson(statusResponse);
    if (!statusResponse.ok || status.network !== "devnet") {
      throw new Error(status.error || "Could not verify the Solana Devnet RPC endpoint.");
    }

    this.web3 = await import("https://esm.sh/@solana/web3.js@1.95.3");
    this.anchor = await import("https://esm.sh/@coral-xyz/anchor@0.30.1");
    this.connection = new this.web3.Connection(CONFIG.rpcEndpoint, "confirmed");

    let response;
    try {
      response = await fetch(CONFIG.idlLocation);
    } catch {
      throw new Error(`Could not load the generated Anchor IDL at ${CONFIG.idlLocation}.`);
    }
    const idl = await parseApiJson(response);
    if (!response.ok) throw new Error(idl.error || "Could not load the generated Anchor IDL.");
    if (idl.address !== CONFIG.programId) {
      throw new Error("The generated IDL program address does not match the backend configuration.");
    }

    const provider = new this.anchor.AnchorProvider(this.connection, this.wallet.provider, { commitment: "confirmed" });
    this.program = new this.anchor.Program(idl, provider);
  }

  deriveCampaignPda(creator, campaignId) {
    if (!this.program || !this.web3 || !this.anchor) throw new Error("Blockchain client is not initialized.");
    const campaignIdBytes = new Uint8Array(new this.anchor.BN(campaignId).toArray("le", 8));
    const programId = new this.web3.PublicKey(CONFIG.programId);
    return this.web3.PublicKey.findProgramAddressSync(
      [new TextEncoder().encode("campaign"), new this.web3.PublicKey(creator).toBuffer(), campaignIdBytes],
      programId
    )[0];
  }

  async fetchCampaignAccounts() {
    await this.loadConfiguration();
    const response = await fetch("/api/solana/campaigns");
    const result = await parseApiJson(response);
    if (!response.ok) throw new Error(result.error || "Could not read campaigns from Solana Devnet.");
    return result.campaigns;
  }

  async confirm(signature) {
    const result = await this.connection.confirmTransaction(signature, "confirmed");
    if (result.value.err) throw new Error(`Solana transaction failed: ${JSON.stringify(result.value.err)}`);
    return signature;
  }

  async createCampaign({ title, location, description, targetLamports, treasury }) {
    await this.initialize();
    const creator = this.wallet.publicKey;
    const existing = await this.fetchCampaignAccounts();
    const nextId = existing
      .filter((campaign) => campaign.creator === creator.toBase58())
      .reduce((highest, campaign) => {
        const id = new this.anchor.BN(campaign.campaignId);
        return id.gt(highest) ? id : highest;
      }, new this.anchor.BN(-1))
      .add(new this.anchor.BN(1));
    const campaign = this.deriveCampaignPda(creator, nextId);
    const signature = await this.program.methods
      .createCampaign(
        nextId,
        title,
        location,
        description,
        new this.anchor.BN(String(targetLamports)),
        new this.web3.PublicKey(treasury)
      )
      .accounts({
        campaign,
        creator,
        systemProgram: this.web3.SystemProgram.programId
      })
      .rpc();
    return { signature: await this.confirm(signature), campaignId: nextId.toString(), campaign: campaign.toBase58() };
  }

  async contribute({ campaignAddress, amountLamports }) {
    await this.initialize();
    const campaignKey = new this.web3.PublicKey(campaignAddress);
    const campaign = await this.program.account.campaign.fetch(campaignKey);
    const signature = await this.program.methods
      .contribute(new this.anchor.BN(String(amountLamports)))
      .accounts({
        campaign: campaignKey,
        donor: this.wallet.publicKey,
        treasury: campaign.treasury,
        systemProgram: this.web3.SystemProgram.programId
      })
      .rpc();
    return { signature: await this.confirm(signature) };
  }

  async recordDistribution({ campaignAddress, packages }) {
    await this.initialize();
    const campaignKey = new this.web3.PublicKey(campaignAddress);
    const campaign = await this.program.account.campaign.fetch(campaignKey);
    if (!campaign.creator.equals(this.wallet.publicKey)) {
      throw new Error("Only the wallet that created this campaign can submit a distribution report.");
    }
    const signature = await this.program.methods
      .recordDistribution(packages)
      .accounts({ campaign: campaignKey, creator: this.wallet.publicKey })
      .rpc();
    return { signature: await this.confirm(signature) };
  }
}
