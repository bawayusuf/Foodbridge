export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#039;"
  })[char]);
}

export function shortAddress(address) {
  if (!address) return "";
  return `${address.slice(0, 4)}...${address.slice(-4)}`;
}

export function explorerUrl(signatureOrAddress, type = "tx") {
  return `https://explorer.solana.com/${type}/${encodeURIComponent(signatureOrAddress)}?cluster=devnet`;
}

export function setError(element, message) {
  element.textContent = message;
  element.classList.toggle("visible", Boolean(message));
}

export function backendUnavailableMessage() {
  if (window.location.protocol === "file:") {
    return "This page was opened directly from a file. Run npm start from the FOODBRIDGE folder, then open http://localhost:3000.";
  }
  return "FOODBRIDGE backend is unavailable. Run npm start and open http://localhost:3000.";
}

export async function parseApiJson(response) {
  try {
    return await response.json();
  } catch {
    if (window.location.protocol === "file:") {
      throw new Error(backendUnavailableMessage());
    }
    throw new Error(`The backend returned an empty or invalid JSON response (HTTP ${response.status}).`);
  }
}
