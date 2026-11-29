import { AuthApiError } from './auth-api';

export type AdminDirectoryRole = 'user' | 'agent' | 'field_officer';

export type AdminDirectoryUser = {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  role: AdminDirectoryRole;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getApiUrl() {
  const apiUrl = process.env.EXPO_PUBLIC_API_URL?.trim().replace(/\/+$/, '');
  if (!apiUrl) {
    throw new Error('Set EXPO_PUBLIC_API_URL in the app environment.');
  }
  return apiUrl;
}

export async function getAdminDirectory(
  token: string,
  role: AdminDirectoryRole,
): Promise<AdminDirectoryUser[]> {
  const apiUrl = getApiUrl();
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/api/admin/users?role=${role}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    throw new Error(`Cannot reach the Gocofa API at ${apiUrl}. Check that the server is running.`);
  }

  const payload: unknown = await response.json();
  if (!response.ok) {
    const message = isRecord(payload) && typeof payload.error === 'string'
      ? payload.error
      : 'The directory could not be loaded.';
    throw new AuthApiError(message, response.status);
  }
  if (!isRecord(payload) || !Array.isArray(payload.users)) {
    throw new Error('The server returned an invalid directory response.');
  }

  return payload.users.map((user): AdminDirectoryUser => {
    if (
      !isRecord(user) ||
      typeof user.id !== 'string' ||
      typeof user.fullName !== 'string' ||
      !(typeof user.email === 'string' || user.email === null) ||
      !(typeof user.phone === 'string' || user.phone === null) ||
      user.role !== role
    ) {
      throw new Error('The server returned an invalid directory entry.');
    }

    return {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      phone: user.phone,
      role,
    };
  });
}
