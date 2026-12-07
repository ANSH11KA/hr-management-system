import api from "../../api";
import { blobErrorMessage } from "../../utils/download";

// Opens (new tab) or downloads a policy PDF; version: an earlier one.
// The tab opens during the click so pop-up blockers allow it.
export async function openPolicyDocument(policy, { download = false, version } = {}) {
  const tab = download ? null : window.open("about:blank", "_blank");
  if (!download && !tab) throw new Error("Please allow pop-ups to view the policy PDF.");
  try {
    const params = { ...(download ? { download: "true" } : {}), ...(version ? { version } : {}) };
    const response = await api.get(`/policies/${policy._id}/document`, { params, responseType: "blob" });
    const url = URL.createObjectURL(new Blob([response.data], { type: "application/pdf" }));
    if (download) {
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = policy.attachment?.fileName || "policy.pdf";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } else if (tab && !tab.closed) {
      tab.location.href = url;
    }
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (error) {
    if (tab && !tab.closed) tab.close();
    throw new Error(await blobErrorMessage(error, "Unable to open the policy document."), { cause: error });
  }
}

export const formatDate = (date) =>
  date ? new Date(date).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "Not specified";

export const formatDateTime = (date) =>
  date ? new Date(date).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "";

// YYYY-MM-DD in IST, for date inputs.
export const toDateInput = (date) => (date ? new Date(new Date(date).getTime() + 5.5 * 3600000).toISOString().slice(0, 10) : "");
