import { ENV } from "../config/environments";
import type { User } from "../types/chat";

export type AuthResult = { token: string; user: User };

const AUTH_REQUEST_TIMEOUT_MS = 60_000;

async function authFetch(
  url: string,
  init: RequestInit,
): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    AUTH_REQUEST_TIMEOUT_MS,
  );
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error("SecureChat authentication request timed out.");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function readJsonResponse<T>(
  response: Response,
  endpoint: string,
): Promise<T> {
  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  if (!contentType.includes("application/json")) {
    throw new Error(
      `${endpoint} returned a non-JSON response (HTTP ${response.status}).`,
    );
  }
  try {
    return (await response.json()) as T;
  } catch {
    throw new Error(
      `${endpoint} returned invalid JSON (HTTP ${response.status}).`,
    );
  }
}

async function postAuth<T>(
  path: string,
  payload: Record<string, string>,
): Promise<T> {
  const response = await authFetch(`${ENV.SOCKET_URL}/auth/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const result = await readJsonResponse<T & { error?: string }>(
    response,
    "Authentication service",
  );
  if (!response.ok) {
    throw new Error(result.error ?? "Authentication failed.");
  }
  return result;
}

export async function signUp(
  name: string,
  phone: string,
  password: string,
  avatar?: string,
): Promise<void> {
  await postAuth<{ ok: boolean }>("signup", {
    name,
    phone,
    password,
    ...(avatar ? { avatar } : {}),
  });
}

export async function getSignedInUser(token: string): Promise<User | null> {
  const response = await authFetch(`${ENV.SOCKET_URL}/auth/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (response.status === 401) return null;
  const result = await readJsonResponse<{
    user?: User;
    error?: string;
  }>(response, "Session service");
  if (!response.ok) {
    throw new Error(result.error ?? "Could not verify the session.");
  }
  if (!result.user) throw new Error("Session response did not include a user.");
  return result.user;
}

export function signIn(phone: string, password: string): Promise<AuthResult> {
  return postAuth<AuthResult>("login", { phone, password });
}

export async function signOut(token: string): Promise<void> {
  const response = await authFetch(`${ENV.SOCKET_URL}/auth/logout`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    const result = await readJsonResponse<{ error?: string }>(
      response,
      "Sign-out service",
    );
    throw new Error(result.error ?? "Could not sign out.");
  }
}

export async function deleteAccount(token: string): Promise<void> {
  const response = await authFetch(`${ENV.SOCKET_URL}/auth/delete-account`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (response.ok) return;

  const result = await readJsonResponse<{ error?: string }>(
    response,
    "Account deletion service",
  );
  throw new Error(result.error ?? "Could not delete the account.");
}
