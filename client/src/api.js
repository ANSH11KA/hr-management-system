
import axios from "axios";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "http://localhost:5000/api",
});

api.interceptors.request.use((cfg) => {
  const token = localStorage.getItem("token");

  if (token) {
    cfg.headers.Authorization = `Bearer ${token}`;
  }

  return cfg;
});

// A file request (responseType "blob") gets its error as a Blob: turn a
// JSON one back into an object, so errMsg shows the server's message (for
// example "File missing, please upload again.").
const readBlobError = async (error) => {
  const data = error?.response?.data;
  if (typeof Blob === "undefined" || !(data instanceof Blob) || !/json/i.test(data.type || "")) return;
  try {
    error.response.data = JSON.parse(await data.text());
  } catch {
    // Not JSON after all: leave it.
  }
};

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    await readBlobError(error);
    if (
      error.response?.status === 401 &&
      !error.config?.url?.includes("/auth/login")
    ) {
      localStorage.removeItem("token");
      window.location.href = "/login";
    }

    return Promise.reject(error);
  }
);

export const errMsg = (error) =>
  error.response?.data?.message || error.message || "Something went wrong";

export default api;
