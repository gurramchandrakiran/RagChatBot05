import axios from "axios";

export const api = axios.create({
  baseURL: "http://localhost:5000",
  withCredentials: true,
});

function csrfToken() {
  const entry = document.cookie
    .split("; ")
    .find(value => value.startsWith("rag_csrf="));
  return entry ? decodeURIComponent(entry.slice("rag_csrf=".length)) : "";
}

api.interceptors.request.use(config => {
  if (["post", "put", "patch", "delete"].includes(config.method)) {
    const token = csrfToken();
    if (token) config.headers["X-CSRF-Token"] = token;
  }
  return config;
});

export async function initializeCsrf() {
  await api.get("/api/auth/csrf");
}
