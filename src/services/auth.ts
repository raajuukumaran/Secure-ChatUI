import { ENV } from "../config/environments";
import type { User } from "../types/chat";

export type AuthResult = { token: string; user: User };
export type AdminManagedUser = {
  id: string;
  name: string;
  avatar?: string;
  online: boolean;
  disabled: boolean;
  isAdmin: boolean;
};

async function postAuth<T>(
  path: string,
  payload: Record<string, string>,
): Promise<T> {
  const response = await fetch(`${ENV.SOCKET_URL}/auth/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const result = (await response.json()) as T & { error?: string };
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
  const response = await fetch(`${ENV.SOCKET_URL}/auth/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (response.status === 401) return null;
  const result = (await response.json()) as { user?: User; error?: string };
  if (!response.ok) {
    throw new Error(result.error ?? "Could not verify the session.");
  }
  if (!result.user) throw new Error("Session response did not include a user.");
  return result.user;
}

export async function signIn(phone: string, password: string): Promise<AuthResult> {
  const session = await postAuth<AuthResult>("login", { phone, password });

  try {
    const verifiedUser = await getSignedInUser(session.token);
    if (verifiedUser) {
      return {
        token: session.token,
        user: {
          ...session.user,
          ...verifiedUser,
          phone: verifiedUser.phone ?? session.user.phone ?? phone,
        },
      };
    }
  } catch (error) {
    console.warn("[auth] Could not refresh login user details:", error);
  }

  return session;
}

export async function signOut(token: string): Promise<void> {
  const response = await fetch(`${ENV.SOCKET_URL}/auth/logout`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    const result = (await response.json()) as { error?: string };
    throw new Error(result.error ?? "Could not sign out.");
  }
}

async function adminRequest<T>(
  token: string,
  path: string,
  body?: Record<string, unknown>,
): Promise<T> {
  const response = await fetch(`${ENV.SOCKET_URL}${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = (await response.json()) as T & { error?: string };
  if (!response.ok) {
    throw new Error(result.error ?? "Administrator request failed.");
  }
  return result;
}

export async function listAdminUsers(
  token: string,
): Promise<AdminManagedUser[]> {
  const result = await adminRequest<{ users: AdminManagedUser[] }>(
    token,
    "/admin/users",
  );
  return result.users;
}

export async function logoutAdminUser(
  token: string,
  userId: string,
): Promise<void> {
  await adminRequest<{ ok: boolean }>(
    token,
    `/admin/users/${encodeURIComponent(userId)}/logout`,
    {},
  );
}

export async function setAdminUserDisabled(
  token: string,
  userId: string,
  disabled: boolean,
): Promise<void> {
  await adminRequest<{ ok: boolean }>(
    token,
    `/admin/users/${encodeURIComponent(userId)}/disable`,
    { disabled },
  );
}

export async function deleteAccount(token: string): Promise<void> {
  const attempts: Array<{ path: string; method: "POST" | "DELETE" }> = [
    { path: "/auth/delete-account", method: "POST" },
    { path: "/auth/delete", method: "POST" },
    { path: "/auth/account", method: "DELETE" },
  ];

  for (const attempt of attempts) {
    const response = await fetch(`${ENV.SOCKET_URL}${attempt.path}`, {
      method: attempt.method,
      headers: { Authorization: `Bearer ${token}` },
    });
    if (response.ok) return;
    if (response.status !== 404) {
      const result = (await response.json()) as { error?: string };
      throw new Error(result.error ?? "Could not delete the account.");
    }
  }

  throw new Error("This server does not support account deletion yet.");
}
