import { WalletManager } from "./wallet.js";
import { BlockchainClient } from "./blockchain.js";
import { DEMO_CAMPAIGNS, renderCampaigns } from "./campaigns.js";
import { backendUnavailableMessage, escapeHtml, parseApiJson, shortAddress, setError } from "./utils.js";

const walletButton = document.querySelector("#wallet-button");
const campaignGrid = document.querySelector("#campaign-grid");
const blockchainStatus = document.querySelector("#blockchain-status");
const workerForm = document.querySelector("#worker-form");
const workerList = document.querySelector("#worker-list");
const workerEmpty = document.querySelector("#worker-empty");
const workerProfiles = [];
const workerDeleteTokens = new Map();
let campaigns = [...DEMO_CAMPAIGNS];
let demoMode = true;
let blockchainError = "";

const wallet = new WalletManager((publicKey) => {
  if (publicKey) {
    walletButton.textContent = `${shortAddress(publicKey.toBase58())} · Disconnect`;
  } else {
    walletButton.textContent = "Connect wallet";
  }
  render();
});
const blockchain = new BlockchainClient(wallet);

function render() {
  renderCampaigns(campaigns, campaignGrid, wallet.publicKey?.toBase58(), {
    contribute: openContribute,
    distribute: openDistribution
  });
  if (!campaigns.length && !demoMode) {
    campaignGrid.innerHTML = "<p class=\"empty-state\">No campaigns have been created on Solana Devnet yet.</p>";
  }
  const contributed = campaigns.reduce((sum, campaign) => sum + (Number(campaign.total) || 0), 0);
  const packages = campaigns.reduce((sum, campaign) => sum + (Number(campaign.packages) || 0), 0);
  document.querySelector("#impact-stats").innerHTML = `
    <div class="stat"><strong>${campaigns.length}</strong><span>Campaigns</span></div>
    <div class="stat"><strong>${campaigns.reduce((sum,c) => sum + (Number(c.count)||0), 0)}</strong><span>Contributions</span></div>
    <div class="stat"><strong>${contributed.toFixed(2)} SOL</strong><span>Recorded SOL</span></div>
    <div class="stat"><strong>${packages}</strong><span>Packages reported</span></div>`;
  document.querySelector("#impact-source").textContent = demoMode
    ? "Data source: clearly labelled demonstration data. No on-chain program is configured."
    : "Data source: Anchor campaign accounts on Solana Devnet.";
  if (blockchainError) {
    blockchainStatus.innerHTML = `<strong>Blockchain setup:</strong> ${escapeHtml(blockchainError)}`;
  } else {
    blockchainStatus.innerHTML = demoMode
      ? "<strong>Blockchain not configured.</strong> Campaign figures below are demonstration data. Set the program ID and generated IDL to load real Devnet accounts."
      : "<strong>Devnet connected.</strong> Figures are loaded from on-chain campaign accounts.";
  }
}

async function connectWallet() {
  if (wallet.publicKey) {
    await wallet.disconnect();
    return;
  }
  try {
    await wallet.connect();
  } catch (error) {
    alert(error.message);
  }
}

function renderWorkerProfiles() {
  workerEmpty.hidden = workerProfiles.length > 0;
  workerList.replaceChildren();
  for (const profile of workerProfiles) {
    const card = document.createElement("article");
    card.className = "worker-card";

    const workType = document.createElement("span");
    workType.className = "status-pill";
    workType.textContent = profile.workType;
    card.append(workType);

    const title = document.createElement("h4");
    title.textContent = profile.displayName;
    card.append(title);

    for (const [label, value] of [
      ["Skills", profile.skills],
      ["Area", profile.location],
      ["Experience", profile.experience],
      ["Looking for", profile.availability]
    ]) {
      const detail = document.createElement("p");
      const strong = document.createElement("strong");
      strong.textContent = `${label}: `;
      detail.append(strong, document.createTextNode(value));
      card.append(detail);
    }

    if (profile.contact) {
      const actions = document.createElement("div");
      actions.className = "worker-contact";
      const digits = profile.contact.replace(/\D/g, "");
      const whatsapp = document.createElement("a");
      whatsapp.className = "button button-primary";
      whatsapp.href = `https://wa.me/${digits}`;
      whatsapp.target = "_blank";
      whatsapp.rel = "noopener noreferrer";
      whatsapp.textContent = "WhatsApp";
      const call = document.createElement("a");
      call.className = "button button-secondary";
      call.href = `tel:${profile.contact.replace(/[^\d+]/g, "")}`;
      call.textContent = "Call";
      actions.append(whatsapp, call);
      card.append(actions);
    }

    const removeButton = document.createElement("button");
    removeButton.className = "button button-secondary button-full";
    removeButton.type = "button";
    removeButton.textContent = "Remove this profile";
    removeButton.addEventListener("click", async () => {
      const deleteToken = workerDeleteTokens.get(profile.id)
        || window.prompt("Enter the private removal key shown when this profile was created.");
      if (!deleteToken) return;
      if (!window.confirm("Remove this worker profile from the public directory?")) return;
      removeButton.disabled = true;
      try {
        const response = await fetch(`/api/workers/${encodeURIComponent(profile.id)}`, {
          method: "DELETE",
          headers: { "X-Profile-Delete-Token": deleteToken }
        });
        const result = response.status === 204 ? {} : await parseApiJson(response);
        if (!response.ok) throw new Error(result.error || "Could not remove profile.");
        workerDeleteTokens.delete(profile.id);
        await loadWorkerProfiles();
      } catch (error) {
        alert(error.message);
        removeButton.disabled = false;
      }
    });
    card.append(removeButton);
    workerList.append(card);
  }
}

async function loadWorkerProfiles() {
  try {
    const response = await fetch("/api/workers");
    const result = await parseApiJson(response);
    if (!response.ok) throw new Error(result.error || "Could not load worker profiles.");
    workerProfiles.splice(0, workerProfiles.length, ...result.workers);
    workerEmpty.textContent = "No worker profiles have been added yet. Be the first to share your skills.";
  } catch (error) {
    workerProfiles.splice(0, workerProfiles.length);
    const message = window.location.protocol === "file:" ? backendUnavailableMessage() : error.message;
    workerEmpty.textContent = `Worker directory unavailable: ${message}`;
  }
  renderWorkerProfiles();
}

function showTransactionResult(elementId, signature, message) {
  const container = document.querySelector(`#${elementId}`);
  container.replaceChildren(document.createTextNode(`${message} `));
  const link = document.createElement("a");
  link.href = `https://explorer.solana.com/tx/${encodeURIComponent(signature)}?cluster=devnet`;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = "View confirmed transaction";
  container.append(link);
  container.hidden = false;
}

function selectWorkTab(tabId) {
  document.querySelectorAll(".work-tab").forEach((tab) => {
    const selected = tab.id === tabId;
    tab.classList.toggle("active", selected);
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
    document.getElementById(tab.getAttribute("aria-controls")).hidden = !selected;
  });
}

const workTabs = [...document.querySelectorAll(".work-tab")];
workTabs.forEach((tab) => {
  tab.addEventListener("click", () => selectWorkTab(tab.id));
  tab.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const step = event.key === "ArrowRight" ? 1 : -1;
      const currentIndex = workTabs.indexOf(event.currentTarget);
      const nextIndex = (currentIndex + step + workTabs.length) % workTabs.length;
      selectWorkTab(workTabs[nextIndex].id);
      workTabs[nextIndex].focus();
    }
  });
});

document.querySelector("[data-select-work-tab]").addEventListener("click", () => {
  selectWorkTab("offer-skills-tab");
  document.querySelector("#offer-skills-tab").focus();
});

workerForm.addEventListener("submit", (event) => {
  event.preventDefault();
  submitWorkerProfile();
});

async function submitWorkerProfile() {
  const error = document.querySelector("#worker-errors");
  const createdNotice = document.querySelector("#worker-created");
  setError(error, "");
  createdNotice.hidden = true;
  const data = Object.fromEntries(new FormData(workerForm));
  if (!data.displayName.trim() || !data.skills.trim() || !data.experience.trim() || !data.availability.trim() || !data.location.trim()) {
    setError(error, "Complete each required profile field.");
    return;
  }
  if (data.contact && (!/^[+0-9\s()-]{7,20}$/.test(data.contact) || data.contact.replace(/\D/g, "").length < 7 || data.contact.replace(/\D/g, "").length > 15)) {
    setError(error, "Enter a valid phone number, including country code if possible, or leave it blank.");
    return;
  }
  if (data.contact && !workerForm.elements.contactConsent.checked) {
    setError(error, "To display your contact number, confirm the contact-sharing checkbox. Otherwise remove the number.");
    return;
  }
  try {
    const response = await fetch("/api/workers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        displayName: data.displayName.trim(),
        workType: data.workType,
        skills: data.skills.trim(),
        experience: data.experience.trim(),
        availability: data.availability.trim(),
        location: data.location.trim(),
        contact: data.contact.trim(),
        contactConsent: workerForm.elements.contactConsent.checked
      })
    });
    const result = await parseApiJson(response);
    if (!response.ok) throw new Error(result.error || "Could not save your profile.");
    workerDeleteTokens.set(result.worker.id, result.deleteToken);
    workerForm.reset();
    createdNotice.replaceChildren(
      document.createTextNode("Profile saved. Save this one-time removal key somewhere private: ")
    );
    const token = document.createElement("code");
    token.textContent = result.deleteToken;
    createdNotice.append(token);
    createdNotice.hidden = false;
    await loadWorkerProfiles();
    selectWorkTab("browse-workers-tab");
    document.querySelector("#browse-workers-tab").focus();
  } catch (reason) {
    setError(error, reason.message);
  }
}

walletButton.addEventListener("click", connectWallet);

document.querySelector(".nav-toggle").addEventListener("click", (event) => {
  const links = document.querySelector("#nav-links");
  const open = links.classList.toggle("open");
  event.currentTarget.setAttribute("aria-expanded", String(open));
});

document.querySelectorAll("[data-open-create]").forEach((button) => {
  button.addEventListener("click", async () => {
    if (!wallet.publicKey) {
      alert("Connect a Phantom wallet on Solana Devnet before creating or contributing.");
      return;
    }
    document.querySelector("#create-dialog").showModal();
  });
});

document.querySelectorAll("[data-close-dialog]").forEach((button) => {
  button.addEventListener("click", () => button.closest("dialog").close());
});

function openContribute(campaignId) {
  if (!wallet.publicKey) {
    alert("Connect a Phantom wallet on Solana Devnet first.");
    return;
  }
  if (demoMode) {
    alert("This is demonstration data. No real or test transaction can be submitted until the Anchor program is configured.");
    return;
  }
  const campaign = campaigns.find((item) => String(item.id) === String(campaignId));
  document.querySelector("#contribute-title").textContent = `Contribute to ${campaign?.title || "campaign"}`;
  document.querySelector("#contribute-form [name=campaignId]").value = campaignId;
  document.querySelector("#contribute-dialog").showModal();
}

function openDistribution(campaignId) {
  if (!wallet.publicKey) {
    alert("Connect a Phantom wallet on Solana Devnet first.");
    return;
  }
  if (demoMode) {
    alert("Demonstration campaigns do not support on-chain distribution updates.");
    return;
  }
  document.querySelector("#distribution-form [name=campaignId]").value = campaignId;
  document.querySelector("#distribution-dialog").showModal();
}

document.querySelector("#create-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const error = document.querySelector("#create-errors");
  setError(error, "");
  const data = Object.fromEntries(new FormData(form));
  if (data.title.trim().length === 0 || data.title.length > 50) return setError(error, "Enter a title of 1–50 characters.");
  if (data.location.trim().length === 0 || data.location.length > 40) return setError(error, "Enter a location of 1–40 characters.");
  if (!data.description.trim()) return setError(error, "Enter a campaign description.");
  const target = Number(data.target);
  if (!Number.isFinite(target) || target < 0.001 || !Number.isSafeInteger(Math.round(target * 1_000_000_000))) {
    return setError(error, "Enter a valid target of at least 0.001 test SOL.");
  }
  try {
    const result = await blockchain.createCampaign({
      title: data.title.trim(),
      location: data.location.trim(),
      description: data.description.trim(),
      targetLamports: Math.round(target * 1_000_000_000),
      treasury: data.treasury.trim()
    });
    showTransactionResult("create-success", result.signature, "Campaign created on Devnet.");
    await loadOnChainCampaigns();
  } catch (reason) {
    setError(error, reason.message);
  }
});

document.querySelector("#contribute-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const error = document.querySelector("#contribute-errors");
  setError(error, "");
  const data = Object.fromEntries(new FormData(form));
  const amount = Number(data.amount);
  if (!Number.isFinite(amount) || amount < 0.001 || !Number.isSafeInteger(Math.round(amount * 1_000_000_000))) {
    return setError(error, "Enter a valid amount of at least 0.001 test SOL.");
  }
  document.querySelector("#contribute-review").textContent =
    `Review: ${amount} test SOL will be sent to the campaign treasury only after wallet confirmation.`;
  try {
    const result = await blockchain.contribute({
      campaignAddress: data.campaignId,
      amountLamports: Math.round(amount * 1_000_000_000)
    });
    showTransactionResult("contribute-success", result.signature, "Contribution confirmed on Devnet.");
    await loadOnChainCampaigns();
  } catch (reason) {
    setError(error, reason.message);
  }
});

document.querySelector("#distribution-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const error = document.querySelector("#distribution-errors");
  setError(error, "");
  const data = Object.fromEntries(new FormData(form));
  const packages = Number(data.packages);
  if (!Number.isSafeInteger(packages) || packages < 1) return setError(error, "Enter a whole number of packages.");
  try {
    const result = await blockchain.recordDistribution({campaignAddress:data.campaignId, packages});
    showTransactionResult("distribution-success", result.signature, "Distribution update confirmed on Devnet.");
    await loadOnChainCampaigns();
  } catch (reason) {
    setError(error, reason.message);
  }
});

async function loadOnChainCampaigns() {
  try {
    await blockchain.loadConfiguration();
    if (!blockchain.isConfigured()) {
      blockchainError = "";
      render();
      return;
    }
    const accounts = await blockchain.fetchCampaignAccounts();
    campaigns = accounts.map((account) => ({
        id:account.address,
        publicKey:account.address,
        title:account.title,
        location:account.location,
        description:account.description,
        organiser:shortAddress(account.creator),
        target:Number(account.targetLamports) / 1_000_000_000,
        total:Number(account.totalContributed) / 1_000_000_000,
        count:account.contributionCount,
        packages:account.packagesDistributed,
        status:account.active ? "Active" : "Inactive",
        demo:false,
      }));
    demoMode = false;
    blockchainError = "";
  } catch (error) {
    blockchainError = error.message;
  }
  render();
}

render();
loadWorkerProfiles();
loadOnChainCampaigns();
