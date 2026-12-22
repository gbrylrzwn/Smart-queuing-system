import axios, { AxiosInstance, InternalAxiosRequestConfig, AxiosResponse, AxiosError, AxiosRequestConfig } from 'axios';
import { clearClientStorage } from '../utils/clearClientStorage';
import { getOrCreateDeviceId } from '../utils/deviceId';
import { getCachedOrLoad, getCacheTtlMs, invalidateCacheForMutation } from './requestCache';

interface RetryAxiosRequestConfig extends InternalAxiosRequestConfig {
  _retryCount?: number;
}

const axiosClient: AxiosInstance = axios.create({
  baseURL: process.env.REACT_APP_API_URL || 'http://localhost:5000/api',
  timeout: 20000,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

axiosClient.interceptors.request.use(
  (config: InternalAxiosRequestConfig): InternalAxiosRequestConfig => {
    const token = localStorage.getItem('token');

    if (config.headers) {
      config.headers.set('x-device-id', getOrCreateDeviceId());
      if (token) config.headers.set('Authorization', `Bearer ${token}`);
    }

    return config;
  },
  (error: AxiosError) => {
    return Promise.reject(error);
  }
);

axiosClient.interceptors.response.use(
  (response: AxiosResponse): AxiosResponse => {
    const method = String(response.config?.method || 'get').toLowerCase();
    if (method !== 'get' && response.config?.url) {
      invalidateCacheForMutation(response.config.url);
    }
    return response;
  },
  async (error: AxiosError) => {
    const config = error.config as RetryAxiosRequestConfig | undefined;
    const status = error.response?.status;
    const requestUrl = config?.url || '';

    // ניסיון חוזר אוטומטי במקרה של התעוררות שרת בענן (שגיאת רשת, Timeout או 502/503/504), למעט 503 של מצב תחזוקה
    const isMaintenance503 = status === 503 && Boolean((error.response?.data as { maintenanceMode?: boolean; isMaintenanceMode?: boolean } | undefined)?.maintenanceMode || (error.response?.data as { isMaintenanceMode?: boolean } | undefined)?.isMaintenanceMode);
    const isWakeUpError = !isMaintenance503 && (!error.response || status === 502 || status === 503 || status === 504);
    if (config && isWakeUpError && (config._retryCount || 0) < 4) {
      config._retryCount = (config._retryCount || 0) + 1;
      await new Promise((resolve) => setTimeout(resolve, 3500));
      return axiosClient(config);
    }

    // אם האסימון פג תוקף או לא תקין (ולא מדובר בניסיון התחברות כושל) — ננקה את הזיכרון ונעביר למסך ההתחברות
    const responseCode = (error.response?.data as { code?: string } | undefined)?.code;
    const responseError = (error.response?.data as { error?: string } | undefined)?.error;
    const forcedLogout = responseCode === 'ACCOUNT_BLOCKED' || responseCode === 'DEVICE_NOT_ALLOWED';
    const isCredentialAttempt = /\/auth\/(login|verify-otp|admin-device)|\/passkey\/login-verify/.test(requestUrl);
    if (forcedLogout && !isCredentialAttempt) {
      if (responseError) sessionStorage.setItem('authFlash', responseError);
      clearClientStorage();
      if (window.location.pathname !== '/login') {
        window.location.href = '/login';
      }
      return Promise.reject(error);
    }

    const isPublicQueue = requestUrl.includes('/queue/');
    if (status === 401 && !requestUrl.includes('/auth/login') && !requestUrl.includes('/auth/verify-otp') && !isPublicQueue) {
      clearClientStorage();
      if (window.location.pathname !== '/login') {
        window.location.href = '/login';
      }
    }

    return Promise.reject(error);
  }
);

const rawAxiosGet = axiosClient.get.bind(axiosClient);
axiosClient.get = (async (
  url: string,
  config?: AxiosRequestConfig<any>,
): Promise<any> => {
  const hasParams = Boolean(config?.params && Object.keys(config.params).length > 0);
  if (!hasParams && getCacheTtlMs(url) > 0) {
    const payload = await getCachedOrLoad(url, async () => {
      const response = await rawAxiosGet(url, config);
      return { data: response.data, status: response.status };
    });
    return {
      data: payload.data,
      status: payload.status,
      statusText: 'OK',
      headers: {},
      config: (config || {}) as InternalAxiosRequestConfig<any>,
    };
  }
  return rawAxiosGet(url, config);
}) as typeof axiosClient.get;

export default axiosClient;
