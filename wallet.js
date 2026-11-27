export class WalletManager {
  constructor(onChange) {
    this.publicKey = null;
    this.provider = null;
    this.onChange = onChange;
  }

  async connect() {
    const provider = window.solana;
    if (!provider?.isPhantom) throw new Error("Phantom wallet not detected. Install the Phantom browser extension and enable Solana Devnet.");
    try {
      const response = await provider.connect();
      this.provider = provider;
      this.publicKey = response.publicKey;
      this.onChange?.(this.publicKey);
      return this.publicKey;
    } catch (error) {
      throw new Error(error?.message || "Wallet connection was rejected.");
    }
  }

  async disconnect() {
    await this.provider?.disconnect();
    this.publicKey = null;
    this.provider = null;
    this.onChange?.(null);
  }
}
