import { clearClientStorage } from '../utils/clearClientStorage';
import { getOrCreateDeviceId } from '../utils/deviceId';

const baseURL = (process.env.REACT_APP_API_URL || 'http://localhost:5000/api').replace(/\/$/, '');

export class HttpError extends Error {
  response: { status: number; data: any };

  constructor(status: number, data: any) {
    super('Request failed');
    this.response = { status, data };
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function request(method: string, path: string, body?: unknown, attempt = 0): Promise<{ data: any; status: number }> {
  const token = localStorage.getItem('token');
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 20000);
  const url = `${baseURL}${path.startsWith('/') ? path : `/${path}`}`;

  try {
    const response = await fetch(url, {
      method,
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        'x-device-id': getOrCreateDeviceId(),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      const isMaintenance503 = response.status === 503 && Boolean(data?.maintenanceMode || data?.isMaintenanceMode);
      const retryable = !isMaintenance503 && (response.status === 502 || response.status === 503 || response.status === 504);
      if (retryable && attempt < 4) {
        await sleep(3500);
        return request(method, path, body, attempt + 1);
      }

      const requestUrl = path;
      const isPublicQueue = requestUrl.includes('/queue/');
      const responseCode = data?.code;
      const forcedLogout = responseCode === 'ACCOUNT_BLOCKED' || responseCode === 'DEVICE_NOT_ALLOWED';
      const isCredentialAttempt = /\/auth\/(login|verify-otp|admin-device)|\/passkey\/login-verify/.test(requestUrl);
      if (forcedLogout && !isCredentialAttempt && window.location.pathname !== '/login') {
        if (data?.error) sessionStorage.setItem('authFlash', String(data.error));
        clearClientStorage();
        window.location.href = '/login';
      }
      if (
        response.status === 401 &&
        !requestUrl.includes('/auth/login') &&
        !requestUrl.includes('/auth/verify-otp') &&
        !isPublicQueue &&
        window.location.pathname !== '/login'
      ) {
        clearClientStorage();
        window.location.href = '/login';
      }

      throw new HttpError(response.status, data);
    }

    return { data, status: response.status };
  } catch (error) {
    if (!(error instanceof HttpError) && attempt < 4) {
      await sleep(3500);
      return request(method, path, body, attempt + 1);
    }
    throw error;
  } finally {
    window.clearTimeout(timer);
  }
}

export const http = {
  get: (path: string) => request('GET', path),
  post: (path: string, body?: unknown) => request('POST', path, body),
  put: (path: string, body?: unknown) => request('PUT', path, body),
  delete: (path: string, body?: unknown) => request('DELETE', path, body),
};
