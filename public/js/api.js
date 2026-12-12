// Thin fetch wrapper around the PharmaSys REST API.
const BASE = window.PHARMASYS_API || "/api";
const TOKEN_KEY = "pharmasys.token";
const USER_KEY = "pharmasys.user";

export const session = {
  get token() {
    return localStorage.getItem(TOKEN_KEY) || "";
  },
  get user() {
    try {
      return JSON.parse(localStorage.getItem(USER_KEY) || "null");
    } catch {
      return null;
    }
  },
  save(token, user) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  },
  clear() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  },
};

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => (onUnauthorized = fn);

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Calls the API. `body` is sent as JSON. Throws ApiError with a Khmer message. */
export async function api(path, { method = "GET", body, query, timeout = 20000 } = {}) {
  let url = BASE + path;
  if (query) {
    const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== ""));
    if ([...qs].length) url += (url.includes("?") ? "&" : "?") + qs;
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  let res;
  try {
    res = await fetch(url, {
      method,
      signal: ctrl.signal,
      cache: "no-store",
      headers: {
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(session.token ? { Authorization: `Bearer ${session.token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    throw new ApiError(0, err.name === "AbortError" ? "ម៉ាស៊ីនមេឆ្លើយតបយឺតពេក សូមព្យាយាមម្តងទៀត" : "មិនអាចភ្ជាប់ទៅម៉ាស៊ីនមេបានទេ");
  } finally {
    clearTimeout(timer);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty or non-JSON body */
  }
  if (res.status === 401 && path !== "/login") {
    onUnauthorized(data?.error);
  }
  if (!res.ok) throw new ApiError(res.status, data?.error || `សំណើបរាជ័យ (${res.status})`);
  return data;
}
