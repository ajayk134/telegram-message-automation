// Thin API client: cookie auth + CSRF header on mutating requests.
let csrfToken = sessionStorage.getItem("csrf") || "";

export function setCsrf(token: string) {
  csrfToken = token;
  sessionStorage.setItem("csrf", token);
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (method !== "GET" && csrfToken) headers["X-CSRF-Token"] = csrfToken;
  const res = await fetch(path, {
    method,
    headers,
    credentials: "same-origin",
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) {
    window.dispatchEvent(new Event("tgc:unauthorized"));
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const detail = data?.detail;
    const clean = (value: unknown) => String(value ?? "").replace(/^value error,\s*/i, "").trim();
    const message =
      typeof detail === "string"
        ? detail
        : Array.isArray(detail)
          ? [...new Set(detail.map((d: any) => clean(d?.msg ?? d)).filter(Boolean))].join("; ")
          : res.statusText;
    throw new ApiError(res.status, message || "Request failed");
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body),
  patch: <T>(path: string, body?: unknown) => request<T>("PATCH", path, body),
  del: <T>(path: string) => request<T>("DELETE", path),
};