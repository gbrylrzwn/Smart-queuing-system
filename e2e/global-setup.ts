import { execSync, spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { STATE_PATH, SERVER_DIR } from './helpers';

const API = process.env.QA_API_URL || 'http://localhost:5000/api';
const PASSWORD = 'QaMaster#2026';
const PIN = '2468';

type Json = Record<string, any>;

function readDotEnv(filePath: string): Record<string, string> {
  if (!fs.existsSync(filePath)) return {};
  const values: Record<string, string> = {};
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    values[match[1]] = value;
  }
  return values;
}

async function waitForApi(timeoutMs: number): Promise<boolean> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(`${API}/status`);
      if (response.ok) return true;
    } catch {
      // server still booting
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return false;
}

async function api(apiPath: string, options: { method?: string; token?: string; data?: unknown } = {}): Promise<Json> {
  const response = await fetch(`${API}${apiPath}`, {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.data === undefined ? undefined : JSON.stringify(options.data),
  });
  const text = await response.text();
  let body: Json = {};
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = { raw: text };
    }
  }
  if (!response.ok) {
    throw new Error(`${options.method || 'GET'} ${apiPath} -> ${response.status} ${JSON.stringify(body)}`);
  }
  return body;
}

function identity(label: string, seq: number) {
  const tail = String(1000000 + ((Date.now() + seq * 131) % 8999999)).slice(-7);
  const stamp = `${Date.now().toString(36)}${seq}`;
  return {
    name: `QA-MASTER ${label} ${stamp}`,
    email: `qa.${stamp}@qa.smartqueue.test`,
    phone: `059${tail}`,
    password: PASSWORD,
  };
}

async function registerLogin(person: ReturnType<typeof identity>, role: 'CLIENT' | 'BUSINESS_OWNER') {
  await api('/auth/register', {
    method: 'POST',
    data: { ...person, role },
  });
  const logged = await api('/auth/login', {
    method: 'POST',
    data: { phone: person.phone, password: person.password },
  });
  return {
    ...person,
    token: logged.token as string,
    id: Number(logged.user.id),
    role: String(logged.user.role),
  };
}

const workingHours = Array.from({ length: 7 }, (_, day) => ({
  day,
  isOpen: day !== 6,
  openTime: '08:00',
  closeTime: '23:59',
  breakStart: '12:00',
  breakEnd: '12:15',
}));

export default async function globalSetup(): Promise<void> {
  execSync('npx ts-node --transpile-only src/scripts/qaCleanup.ts purge', {
    cwd: SERVER_DIR,
    stdio: 'inherit',
  });

  let startedServer = false;
  if (!(await waitForApi(2500))) {
    const logPath = path.join(__dirname, '.qa-server.log');
    const log = fs.openSync(logPath, 'a');
    const child = spawn('npm run dev', {
      cwd: SERVER_DIR,
      detached: true,
      stdio: ['ignore', log, log],
      shell: true,
      env: process.env,
      windowsHide: true,
    });
    child.unref();
    startedServer = true;
    fs.writeFileSync(path.join(__dirname, '.qa-server.pid'), String(child.pid));
    if (!(await waitForApi(90_000))) {
      throw new Error(`SmartQueue API did not become ready on port 5000. See ${logPath}`);
    }
  }

  const env = readDotEnv(path.join(SERVER_DIR, '.env'));
  const adminLogin = await api('/auth/login', {
    method: 'POST',
    data: { email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD },
  });
  const settingsRes = await api('/admin/settings');
  const originalSettings = {
    maintenanceMode: Boolean(settingsRes.settings?.maintenanceMode),
    launchFreezeMode: Boolean(settingsRes.settings?.launchFreezeMode),
  };
  if (originalSettings.maintenanceMode || originalSettings.launchFreezeMode) {
    await api('/admin/settings', {
      method: 'PUT',
      token: adminLogin.token,
      data: { maintenanceMode: false, launchFreezeMode: false },
    });
  }

  const ownerA = await registerLogin(identity('OwnerA', 1), 'BUSINESS_OWNER');
  const ownerB = await registerLogin(identity('OwnerB', 2), 'BUSINESS_OWNER');
  const client = await registerLogin(identity('Client', 3), 'CLIENT');

  const businessARes = await api('/business/create', {
    method: 'POST',
    token: ownerA.token,
    data: {
      name: `QA-MASTER Salon ${ownerA.phone.slice(-4)}`,
      category: 'HAIR_SALON',
      address: 'דיזנגוף 100 תל אביב',
      workingHours,
    },
  });
  const businessBRes = await api('/business/create', {
    method: 'POST',
    token: ownerB.token,
    data: {
      name: `QA-MASTER Clinic ${ownerB.phone.slice(-4)}`,
      category: 'CLINIC',
      address: 'הרצל 20 חיפה',
      workingHours,
    },
  });
  const businessAId = Number(businessARes.business.id);
  const businessBId = Number(businessBRes.business.id);
  const adminToken = adminLogin.token as string;
  for (const businessId of [businessAId, businessBId]) {
    await api(`/admin/businesses/${businessId}/subscription`, {
      method: 'PUT',
      token: adminToken,
      data: { subscriptionStatus: 'TRIAL', smsQuota: 500, resetSmsCounter: true },
    });
  }

  const serviceARes = await api(`/business/${businessAId}/services`, {
    method: 'POST',
    token: ownerA.token,
    data: { name: 'QA תספורת', price: 80, durationMinutes: 30 },
  });
  const serviceBRes = await api(`/business/${businessBId}/services`, {
    method: 'POST',
    token: ownerB.token,
    data: { name: 'QA ייעוץ', price: 150, durationMinutes: 30 },
  });

  const staffASeed = identity('StaffA', 4);
  const staffBSeed = identity('StaffB', 5);
  const staffARes = await api(`/business/${businessAId}/staff`, {
    method: 'POST',
    token: ownerA.token,
    data: { name: staffASeed.name, serviceIds: [serviceARes.service.id] },
  });
  const staffBRes = await api(`/business/${businessAId}/staff`, {
    method: 'POST',
    token: ownerA.token,
    data: { name: staffBSeed.name, serviceIds: [serviceARes.service.id] },
  });
  await api(`/staff/provision/${staffARes.staff.id}`, {
    method: 'POST',
    token: ownerA.token,
    data: { phone: staffASeed.phone, email: staffASeed.email, password: PASSWORD },
  });
  await api(`/staff/provision/${staffBRes.staff.id}`, {
    method: 'POST',
    token: ownerA.token,
    data: { phone: staffBSeed.phone, email: staffBSeed.email, password: PASSWORD },
  });
  const staffALogin = await api('/auth/login', {
    method: 'POST',
    data: { phone: staffASeed.phone, password: PASSWORD },
  });
  const staffBLogin = await api('/auth/login', {
    method: 'POST',
    data: { phone: staffBSeed.phone, password: PASSWORD },
  });

  await api('/business/addons', {
    method: 'PUT',
    token: ownerA.token,
    data: {
      hasWaitingRoomAddon: true,
      hasKioskAddon: true,
      displayAccessEnabled: true,
      kioskDisplayPin: PIN,
    },
  });

  const state = {
    password: PASSWORD,
    runId: String(Date.now()),
    pin: PIN,
    ownerA,
    ownerB,
    client,
    staffA: { ...staffASeed, token: staffALogin.token, id: Number(staffALogin.user.id), role: 'STAFF' },
    staffB: { ...staffBSeed, token: staffBLogin.token, id: Number(staffBLogin.user.id), role: 'STAFF' },
    businessA: {
      id: businessAId,
      name: businessARes.business.name,
      serviceId: Number(serviceARes.service.id),
      serviceName: 'QA תספורת',
      staffAId: Number(staffARes.staff.id),
      staffBId: Number(staffBRes.staff.id),
      staffAName: staffASeed.name,
      staffBName: staffBSeed.name,
    },
    businessB: {
      id: businessBId,
      name: businessBRes.business.name,
      serviceId: Number(serviceBRes.service.id),
      serviceName: 'QA ייעוץ',
    },
    admin: {
      email: env.ADMIN_EMAIL,
      token: adminLogin.token,
      role: String(adminLogin.user.role),
      id: Number(adminLogin.user.id),
      name: String(adminLogin.user.name || 'admin'),
    },
    originalSettings,
    startedServer,
  };

  fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2));
  console.log(`[qa-setup] ready businessA=${businessAId} businessB=${businessBId}`);
}
