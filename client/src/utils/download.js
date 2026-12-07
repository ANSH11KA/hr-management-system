import api from "../api";

// Download a file from the API (e.g. a CSV report) with the user's token.
// The name comes from Content-Disposition, else `fallbackName`.
export async function downloadFromApi(url, { params, fallbackName = "download" } = {}) {
  const response = await api.get(url, { params, responseType: "blob" });
  const disposition = response.headers?.["content-disposition"] || "";
  const name = /filename="?([^";]+)"?/i.exec(disposition)?.[1] || fallbackName;

  const href = URL.createObjectURL(response.data);
  const link = document.createElement("a");
  link.href = href;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(href);
}

// An error response for a blob request arrives as a Blob; read its JSON
// message so errMsg can show it.
export async function blobErrorMessage(error, fallback = "Download failed.") {
  const data = error?.response?.data;
  if (data instanceof Blob) {
    try {
      return JSON.parse(await data.text())?.message || fallback;
    } catch {
      return fallback;
    }
  }
  return null;
}
