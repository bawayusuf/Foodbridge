import { escapeHtml } from "./utils.js";

export const DEMO_CAMPAIGNS = [
  {id:1,title:"Minna Community Food Basket",location:"Minna, Niger State",organiser:"Demonstration organiser",target:5,total:1.75,count:12,packages:48,status:"Active",demo:true},
  {id:2,title:"Bosso Family Support Fund",location:"Bosso, Minna",organiser:"Demonstration organiser",target:3.5,total:1.2,count:8,packages:24,status:"Active",demo:true},
  {id:3,title:"Weekend Feeding Circle",location:"Maikunkele, Niger State",organiser:"Demonstration organiser",target:8,total:4.6,count:31,packages:92,status:"Active",demo:true}
];

export function renderCampaigns(campaigns, container, walletAddress, handlers) {
  container.innerHTML = campaigns.map((campaign) => {
    const target = Number(campaign.target) || 0;
    const total = Number(campaign.total) || 0;
    const progress = target ? Math.min(100, (total / target) * 100) : 0;
    const signature = campaign.signature ? `<a href="${escapeHtml(campaign.explorerUrl)}" target="_blank" rel="noopener">Transaction history</a>` : "";
    return `<article class="campaign-card">
      <span class="status-pill">${escapeHtml(campaign.status || "Active")}${campaign.demo ? " · Demonstration" : ""}</span>
      <h3>${escapeHtml(campaign.title)}</h3>
      <div class="campaign-meta">
        <p><strong>Location:</strong> ${escapeHtml(campaign.location)}</p>
        ${campaign.description ? `<p>${escapeHtml(campaign.description)}</p>` : ""}
        <p><strong>Organiser:</strong> ${escapeHtml(campaign.organiser)}</p>
        <p><strong>Target:</strong> ${target} SOL</p>
        <p><strong>Contributed:</strong> ${total} SOL · ${Number(campaign.count) || 0} contributions</p>
        <p><strong>Packages reported:</strong> ${Number(campaign.packages) || 0}</p>
      </div>
      <div class="progress-track" aria-label="${progress.toFixed(0)} percent funded"><div class="progress-fill" style="width:${progress}%"></div></div>
      <small>${progress.toFixed(0)}% of target</small>
      ${signature ? `<p>${signature}</p>` : ""}
      <div class="card-actions">
        <button class="button button-primary" type="button" data-contribute="${escapeHtml(campaign.id)}" ${campaign.demo ? "" : ""}>Contribute</button>
        ${walletAddress ? `<button class="button button-secondary" type="button" data-distribute="${escapeHtml(campaign.id)}">Report</button>` : ""}
      </div>
    </article>`;
  }).join("");

  container.querySelectorAll("[data-contribute]").forEach((button) => {
    button.addEventListener("click", () => handlers.contribute(button.dataset.contribute));
  });
  container.querySelectorAll("[data-distribute]").forEach((button) => {
    button.addEventListener("click", () => handlers.distribute(button.dataset.distribute));
  });
}
