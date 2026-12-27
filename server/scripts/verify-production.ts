import http from 'http';
import path from 'path';
import dotenv from 'dotenv';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';

dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

import app from '../src/app';
import prisma from '../src/Config/db';
import { ensureRuntimeColumns } from '../src/Services/schemaEnsure';

interface CheckResult {
  category: string;
  name: string;
  passed: boolean;
  details: string;
}

const results: CheckResult[] = [];

function record(category: string, name: string, passed: boolean, details: string): void {
  results.push({ category, name, passed, details });
  const badge = passed ? '✅ PASS' : '❌ FAIL';
  console.log(`${badge} | [${category}] ${name} — ${details}`);
}

function futureOpenDateIso(daysAhead = 4): string {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  if (d.getDay() === 6) d.setDate(d.getDate() + 1); // Avoid Saturday (Shabbat)
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

async function apiRequest(
  baseUrl: string,
  method: string,
  route: string,
  options: {
    token?: string;
    cookie?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {}
): Promise<{ status: number; data: any; headers: Headers; setCookie: string | null }> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    ...(options.cookie ? { Cookie: options.cookie } : {}),
    ...(options.headers || {}),
  };

  const response = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await response.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }

  return {
    status: response.status,
    data,
    headers: response.headers,
    setCookie: response.headers.get('set-cookie'),
  };
}

async function resolveSuperAdminDeviceId(): Promise<string> {
  try {
    const settings = await prisma.systemSettings.findUnique({
      where: { id: 1 },
      select: { superAdminAllowlist: true },
    });
    if (settings?.superAdminAllowlist) {
      const parsed = JSON.parse(settings.superAdminAllowlist);
      const firstDevice = Array.isArray(parsed?.devices) ? parsed.devices[0]?.deviceId : '';
      if (typeof firstDevice === 'string' && firstDevice.length >= 16) {
        return firstDevice;
      }
    }
  } catch {}
  return 'verify_prod_device_0123456789';
}

async function main() {
  console.log('\n================================================================');
  console.log('🛡️  SmartQueue Production Readiness Verification Suite');
  console.log('================================================================\n');

  let ephemeralServer: http.Server | null = null;
  let baseUrl = process.env.VERIFY_API_URL?.replace(/\/$/, '') || '';

  const createdUserIds: number[] = [];
  const createdBusinessIds: number[] = [];

  try {
    // Ensure schema runtime columns & indexes exist
    await ensureRuntimeColumns();

    if (!baseUrl) {
      ephemeralServer = http.createServer(app);
      await new Promise<void>((resolve) => ephemeralServer!.listen(0, '127.0.0.1', () => resolve()));
      const addr = ephemeralServer.address();
      const port = typeof addr === 'object' && addr ? addr.port : 5000;
      baseUrl = `http://127.0.0.1:${port}/api`;
      console.log(`ℹ️  Running against in-process Express test server: ${baseUrl}\n`);
    } else {
      console.log(`ℹ️  Running against target server: ${baseUrl}\n`);
    }

    // ------------------------------------------------------------------
    // 1. DB Connectivity, /api/health, Security Headers & CORS
    // ------------------------------------------------------------------
    const dbCheckStart = Date.now();
    await prisma.$queryRaw`SELECT 1`;
    record('Health', 'Direct PostgreSQL SELECT 1', true, `OK (${Date.now() - dbCheckStart}ms)`);

    const healthRes = await apiRequest(baseUrl, 'GET', '/health', {
      headers: { Origin: 'https://smartqueue.co.il' },
    });
    const healthOk =
      healthRes.status === 200 &&
      healthRes.data?.status === 'OK' &&
      healthRes.data?.db === 'connected' &&
      typeof healthRes.data?.dbLatencyMs === 'number' &&
      typeof healthRes.data?.memory?.rssMB === 'number';
    record(
      'Health',
      'GET /api/health (DB + Memory)',
      healthOk,
      `HTTP ${healthRes.status}, db=${healthRes.data?.db}, dbLatencyMs=${healthRes.data?.dbLatencyMs}, rssMB=${healthRes.data?.memory?.rssMB}`
    );

    const hasHelmetHeaders =
      healthRes.headers.get('x-content-type-options') === 'nosniff' &&
      Boolean(healthRes.headers.get('x-frame-options') || healthRes.headers.get('content-security-policy')) &&
      !healthRes.headers.get('x-powered-by');
    record(
      'Security',
      'Helmet HTTP Security Headers',
      hasHelmetHeaders,
      `nosniff=${healthRes.headers.get('x-content-type-options')}, poweredBy=${healthRes.headers.get('x-powered-by') || 'hidden'}`
    );

    const corsAllowHeader = healthRes.headers.get('access-control-allow-origin');
    const corsCredHeader = healthRes.headers.get('access-control-allow-credentials');
    record(
      'Security',
      'CORS smartqueue.co.il + Credentials',
      corsAllowHeader === 'https://smartqueue.co.il' && corsCredHeader === 'true',
      `allow-origin=${corsAllowHeader}, allow-credentials=${corsCredHeader}`
    );

    const badCorsRes = await apiRequest(baseUrl, 'GET', '/health', {
      headers: { Origin: 'https://evil-attacker.example' },
    });
    record(
      'Security',
      'CORS Rejects Untrusted Origin + No Stack Leak',
      badCorsRes.status === 403 && !JSON.stringify(badCorsRes.data).includes('Error:'),
      `HTTP ${badCorsRes.status}, body=${JSON.stringify(badCorsRes.data)}`
    );

    // ------------------------------------------------------------------
    // Provision Ephemeral Test Fixtures (2 Businesses, Staff, Clients, Admin)
    // ------------------------------------------------------------------
    const suffix = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
    const tail = suffix.slice(-7);
    const testPassword = `Verify!${tail}`;
    const passwordHash = await bcrypt.hash(testPassword, 10);

    const makeOpenWeek = () =>
      Array.from({ length: 7 }, (_, day) => ({
        day,
        isOpen: day !== 6,
        openTime: '08:00',
        closeTime: '20:00',
        breakStart: '13:00',
        breakEnd: '13:30',
      }));

    const ownerA = await prisma.user.create({
      data: {
        name: 'בעל עסק בדיקה א',
        email: `verify_owner_a_${suffix}@verify.local`,
        phone: `0501${tail.slice(-6)}`,
        password: passwordHash,
        role: 'BUSINESS_OWNER',
      },
    });
    createdUserIds.push(ownerA.id);

    const ownerB = await prisma.user.create({
      data: {
        name: 'בעל עסק בדיקה ב',
        email: `verify_owner_b_${suffix}@verify.local`,
        phone: `0502${tail.slice(-6)}`,
        password: passwordHash,
        role: 'BUSINESS_OWNER',
      },
    });
    createdUserIds.push(ownerB.id);

    const staffUserA = await prisma.user.create({
      data: {
        name: 'איש צוות בדיקה א',
        email: `verify_staff_a_${suffix}@verify.local`,
        phone: `0503${tail.slice(-6)}`,
        password: passwordHash,
        role: 'STAFF',
      },
    });
    createdUserIds.push(staffUserA.id);

    const clientA = await prisma.user.create({
      data: {
        name: 'לקוח בדיקה ראשי',
        email: `verify_client_a_${suffix}@verify.local`,
        phone: `0504${tail.slice(-6)}`,
        password: passwordHash,
        role: 'CLIENT',
      },
    });
    createdUserIds.push(clientA.id);

    const adminUser = await prisma.user.create({
      data: {
        name: 'מנהל בדיקה זמני',
        email: `verify_admin_${suffix}@verify.local`,
        phone: `0505${tail.slice(-6)}`,
        password: passwordHash,
        role: 'SUPER_ADMIN',
      },
    });
    createdUserIds.push(adminUser.id);

    const businessA = await prisma.business.create({
      data: {
        name: `עסק אימות א ${suffix}`,
        category: 'HAIR_SALON',
        address: 'תל אביב',
        ownerId: ownerA.id,
        subscriptionStatus: 'ACTIVE',
        kioskDisplayPin: '4321',
        googleRefreshToken: 'verify-secret-refresh-token-should-never-leak',
        clearingApiKey: 'verify-secret-clearing-key-should-never-leak',
        clearingPageCode: 'verify-page-code',
        workingHours: { create: makeOpenWeek() },
      },
    });
    createdBusinessIds.push(businessA.id);

    const businessB = await prisma.business.create({
      data: {
        name: `עסק אימות ב ${suffix}`,
        category: 'CLINIC',
        address: 'חיפה',
        ownerId: ownerB.id,
        subscriptionStatus: 'ACTIVE',
        workingHours: { create: makeOpenWeek() },
      },
    });
    createdBusinessIds.push(businessB.id);

    const serviceA = await prisma.service.create({
      data: {
        name: 'תספורת בדיקה',
        price: 120,
        durationMinutes: 30,
        businessId: businessA.id,
      },
    });

    const serviceB = await prisma.service.create({
      data: {
        name: 'ייעוץ בדיקה ב',
        price: 200,
        durationMinutes: 30,
        businessId: businessB.id,
      },
    });

    const staffA = await prisma.staff.create({
      data: {
        name: 'איש צוות בדיקה א',
        businessId: businessA.id,
        userId: staffUserA.id,
        googleRefreshToken: 'verify-staff-secret-token',
        services: { connect: [{ id: serviceA.id }] },
      },
    });

    const staffB = await prisma.staff.create({
      data: {
        name: 'איש צוות בדיקה ב',
        businessId: businessB.id,
        services: { connect: [{ id: serviceB.id }] },
      },
    });

    // ------------------------------------------------------------------
    // 2. Authentication, HttpOnly Cookie & RBAC for All Roles
    // ------------------------------------------------------------------
    const loginOwnerA = await apiRequest(baseUrl, 'POST', '/auth/login', {
      body: { email: ownerA.email, password: testPassword },
    });
    const ownerAToken = String(loginOwnerA.data?.token || '');
    const cookieHeader = String(loginOwnerA.setCookie || '');
    const cookieOk = cookieHeader.includes('sq_session=') && cookieHeader.toLowerCase().includes('httponly');
    record(
      'Auth',
      'BUSINESS_OWNER Login + HttpOnly Cookie',
      loginOwnerA.status === 200 && Boolean(ownerAToken) && cookieOk,
      `HTTP ${loginOwnerA.status}, HttpOnly=${cookieOk}`
    );

    // Verify cookie-based authentication works even without Authorization header
    const rawSessionCookie = cookieHeader.split(';')[0] || '';
    const meByCookie = await apiRequest(baseUrl, 'GET', '/auth/me', {
      cookie: rawSessionCookie,
    });
    record(
      'Auth',
      'HttpOnly Cookie Session Authentication',
      meByCookie.status === 200 && meByCookie.data?.user?.id === ownerA.id,
      `HTTP ${meByCookie.status}, userId=${meByCookie.data?.user?.id}`
    );

    const loginOwnerB = await apiRequest(baseUrl, 'POST', '/auth/login', {
      body: { email: ownerB.email, password: testPassword },
    });
    const ownerBToken = String(loginOwnerB.data?.token || '');

    const loginStaffA = await apiRequest(baseUrl, 'POST', '/auth/login', {
      body: { email: staffUserA.email, password: testPassword },
    });
    const staffAToken = String(loginStaffA.data?.token || '');
    record(
      'Auth',
      'STAFF Login',
      loginStaffA.status === 200 && Boolean(staffAToken),
      `HTTP ${loginStaffA.status}, role=${loginStaffA.data?.user?.role}`
    );

    const loginClientA = await apiRequest(baseUrl, 'POST', '/auth/login', {
      body: { email: clientA.email, password: testPassword },
    });
    const clientAToken = String(loginClientA.data?.token || '');
    record(
      'Auth',
      'CLIENT Login',
      loginClientA.status === 200 && Boolean(clientAToken),
      `HTTP ${loginClientA.status}, role=${loginClientA.data?.user?.role}`
    );

    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
      throw new Error('JWT_SECRET is required in server/.env');
    }
    const adminToken = jwt.sign({ userId: adminUser.id, role: 'SUPER_ADMIN' }, jwtSecret, { expiresIn: '1h' });
    const adminDeviceId = await resolveSuperAdminDeviceId();

    const [
      unauthBizRes,
      clientToBizRes,
      clientToStaffRes,
      ownerToAdminRes,
      staffToBizRes,
      staffToInvoiceRes,
      ownerToBizRes,
      staffToDashRes,
      adminToOverviewRes,
    ] = await Promise.all([
      apiRequest(baseUrl, 'GET', '/business/my-business'),
      apiRequest(baseUrl, 'GET', '/business/my-business', { token: clientAToken }),
      apiRequest(baseUrl, 'GET', '/staff/my-dashboard', { token: clientAToken }),
      apiRequest(baseUrl, 'GET', '/admin/overview', { token: ownerAToken }),
      apiRequest(baseUrl, 'GET', '/business/my-business', { token: staffAToken }),
      apiRequest(baseUrl, 'GET', '/invoices/my', { token: staffAToken }),
      apiRequest(baseUrl, 'GET', '/business/my-business', { token: ownerAToken }),
      apiRequest(baseUrl, 'GET', '/staff/my-dashboard', { token: staffAToken }),
      apiRequest(baseUrl, 'GET', '/admin/overview', {
        token: adminToken,
        headers: { 'x-device-id': adminDeviceId },
      }),
    ]);

    record('RBAC', 'Unauthenticated Blocked (401)', unauthBizRes.status === 401, `HTTP ${unauthBizRes.status}`);
    record(
      'RBAC',
      'CLIENT Blocked from Business & Staff APIs',
      clientToBizRes.status === 403 && clientToStaffRes.status === 403,
      `business=${clientToBizRes.status}, staff=${clientToStaffRes.status}`
    );
    record(
      'RBAC',
      'BUSINESS_OWNER Allowed on Own API, Blocked on Admin',
      ownerToBizRes.status === 200 && ownerToAdminRes.status === 403,
      `my-business=${ownerToBizRes.status}, admin/overview=${ownerToAdminRes.status}`
    );
    record(
      'RBAC',
      'STAFF Allowed on Staff Dashboard, Blocked on Business & Invoices',
      staffToDashRes.status === 200 && staffToBizRes.status === 403 && staffToInvoiceRes.status === 403,
      `staff-dash=${staffToDashRes.status}, my-business=${staffToBizRes.status}, invoices=${staffToInvoiceRes.status}`
    );
    record(
      'RBAC',
      'SUPER_ADMIN Allowed on /api/admin/overview',
      adminToOverviewRes.status === 200,
      `HTTP ${adminToOverviewRes.status}`
    );

    // Secret-stripping checks
    const clientBizProfile = await apiRequest(baseUrl, 'GET', `/business/${businessA.id}`, {
      token: clientAToken,
    });
    const pubBiz = clientBizProfile.data?.business || {};
    const noPublicLeaks =
      clientBizProfile.status === 200 &&
      pubBiz.kioskDisplayPin === undefined &&
      pubBiz.googleRefreshToken === undefined &&
      pubBiz.clearingApiKey === undefined &&
      pubBiz.clearingPageCode === undefined &&
      Array.isArray(pubBiz.staff) &&
      pubBiz.staff.every((s: any) => s.googleRefreshToken === undefined);
    record(
      'Security',
      'No Secrets Leaked in GET /api/business/:id',
      noPublicLeaks,
      `status=${clientBizProfile.status}, pin=${pubBiz.kioskDisplayPin}, googleToken=${pubBiz.googleRefreshToken}`
    );

    const ownerBizData = ownerToBizRes.data?.business || {};
    const noOwnerTokenLeaks =
      ownerBizData.googleRefreshToken === undefined &&
      ownerBizData.clearingApiKey === undefined &&
      ownerBizData.googleConnected === true &&
      ownerBizData.hasOwnClearing === true;
    record(
      'Security',
      'No Raw Refresh/API Secrets in GET /api/business/my-business',
      noOwnerTokenLeaks,
      `googleConnected=${ownerBizData.googleConnected}, hasOwnClearing=${ownerBizData.hasOwnClearing}`
    );

    // ------------------------------------------------------------------
    // 3. Appointment Lifecycle + Concurrency Double-Booking Check + IDOR
    // ------------------------------------------------------------------
    const testDate = futureOpenDateIso(4);

    const createAppRes = await apiRequest(baseUrl, 'POST', '/appointments/book', {
      token: clientAToken,
      body: {
        businessId: businessA.id,
        serviceId: serviceA.id,
        serviceIds: [serviceA.id],
        staffId: staffA.id,
        date: testDate,
        startTime: '10:00',
      },
    });
    const createdAppId = Number(createAppRes.data?.appointment?.id || 0);
    record(
      'Appointments',
      'Book Controlled Test Appointment',
      createAppRes.status === 201 && createdAppId > 0,
      `HTTP ${createAppRes.status}, appointmentId=${createdAppId}`
    );

    const fetchOrdersRes = await apiRequest(baseUrl, 'GET', `/appointments/business-orders?date=${testDate}`, {
      token: ownerAToken,
    });
    const foundInBusiness =
      fetchOrdersRes.status === 200 &&
      Array.isArray(fetchOrdersRes.data?.appointments) &&
      fetchOrdersRes.data.appointments.some((a: any) => a.id === createdAppId);
    record(
      'Appointments',
      'Fetch Appointment in Business Schedule',
      foundInBusiness,
      `HTTP ${fetchOrdersRes.status}, found=${foundInBusiness}`
    );

    // Multi-Tenant IDOR Attacks by Owner B against Business A's resources!
    const [idorCancel, idorDeleteApp, idorUpdateStaff, idorDeleteStaff, idorResetClient, idorCrossServicePkg] =
      await Promise.all([
        apiRequest(baseUrl, 'PUT', `/appointments/${createdAppId}/cancel`, { token: ownerBToken }),
        apiRequest(baseUrl, 'DELETE', `/appointments/${createdAppId}`, { token: ownerBToken }),
        apiRequest(baseUrl, 'PUT', `/business/staff/${staffA.id}`, {
          token: ownerBToken,
          body: { name: 'Hacked Staff' },
        }),
        apiRequest(baseUrl, 'DELETE', `/business/staff/${staffA.id}`, { token: ownerBToken }),
        apiRequest(baseUrl, 'POST', `/smart-bi/reset-reliability/${clientA.id}`, { token: ownerBToken }),
        apiRequest(baseUrl, 'POST', '/crm/packages/business', {
          token: ownerBToken,
          body: {
            businessId: businessB.id,
            serviceId: serviceA.id, // Foreign service from Business A!
            name: 'Cross-Tenant Package',
            totalSessions: 5,
            price: 300,
          },
        }),
      ]);

    const idorAllBlocked =
      idorCancel.status === 403 &&
      idorDeleteApp.status === 403 &&
      idorUpdateStaff.status === 403 &&
      idorDeleteStaff.status === 403 &&
      idorResetClient.status === 403 &&
      idorCrossServicePkg.status === 403;
    record(
      'Security',
      'Multi-Tenant IDOR Isolation (6 Cross-Business Attacks Blocked)',
      idorAllBlocked,
      `cancel=${idorCancel.status}, delApp=${idorDeleteApp.status}, updStaff=${idorUpdateStaff.status}, delStaff=${idorDeleteStaff.status}, resetClient=${idorResetClient.status}, crossPkg=${idorCrossServicePkg.status}`
    );

    // Owner A deletes the test appointment cleanly
    const deleteOwnAppRes = await apiRequest(baseUrl, 'DELETE', `/appointments/${createdAppId}`, {
      token: ownerAToken,
    });
    record(
      'Appointments',
      'Owner Deletes Own Test Appointment',
      deleteOwnAppRes.status === 200,
      `HTTP ${deleteOwnAppRes.status}`
    );

    // Concurrency Double-Booking Check: 6 simultaneous clients race for exact same slot (11:00)
    const raceDate = futureOpenDateIso(5);
    const raceClients = await Promise.all(
      Array.from({ length: 6 }, (_, idx) =>
        prisma.user.create({
          data: {
            name: `לקוח מרוץ ${idx + 1}`,
            email: `verify_race_${idx}_${suffix}@verify.local`,
            phone: `053${idx}${tail.slice(-6)}`,
            password: passwordHash,
            role: 'CLIENT',
          },
        })
      )
    );
    raceClients.forEach((c) => createdUserIds.push(c.id));

    const raceTokens = raceClients.map((c) =>
      jwt.sign({ userId: c.id, role: 'CLIENT' }, jwtSecret, { expiresIn: '1h' })
    );

    const raceResponses = await Promise.all(
      raceTokens.map((token) =>
        apiRequest(baseUrl, 'POST', '/appointments/book', {
          token,
          body: {
            businessId: businessA.id,
            serviceId: serviceA.id,
            serviceIds: [serviceA.id],
            staffId: staffA.id,
            date: raceDate,
            startTime: '11:00',
          },
        })
      )
    );

    const winners = raceResponses.filter((r) => r.status === 201);
    const rejected = raceResponses.filter((r) => r.status === 409 || r.status === 400);
    const dbCountForSlot = await prisma.appointment.count({
      where: {
        businessId: businessA.id,
        staffId: staffA.id,
        startTime: '11:00',
        status: { notIn: ['CANCELED', 'NO_SHOW'] },
      },
    });
    record(
      'Concurrency',
      '6-Way Simultaneous Booking Race (Specific Staff)',
      winners.length === 1 && rejected.length === 5 && dbCountForSlot === 1,
      `winners=${winners.length}, rejected=${rejected.length}, dbRows=${dbCountForSlot}`
    );

    // Concurrency Check #2: "First Available Staff" (staffId: null) — 4 simultaneous requests on 1-staff business
    const raceResponsesAuto = await Promise.all(
      raceTokens.slice(0, 4).map((token) =>
        apiRequest(baseUrl, 'POST', '/appointments/book', {
          token,
          body: {
            businessId: businessA.id,
            serviceId: serviceA.id,
            serviceIds: [serviceA.id],
            staffId: null,
            date: futureOpenDateIso(6),
            startTime: '12:00',
          },
        })
      )
    );
    const autoWinners = raceResponsesAuto.filter((r) => r.status === 201);
    const autoRejected = raceResponsesAuto.filter((r) => r.status === 409 || r.status === 400);
    const dbCountAutoSlot = await prisma.appointment.count({
      where: {
        businessId: businessA.id,
        startTime: '12:00',
        status: { notIn: ['CANCELED', 'NO_SHOW'] },
      },
    });
    record(
      'Concurrency',
      '4-Way Simultaneous Booking Race (First Available Staff)',
      autoWinners.length === 1 && autoRejected.length === 3 && dbCountAutoSlot === 1,
      `winners=${autoWinners.length}, rejected=${autoRejected.length}, dbRows=${dbCountAutoSlot}`
    );

    // ------------------------------------------------------------------
    // 4. Subscriptions, SMS Quota, Support Chat & Invoices
    // ------------------------------------------------------------------
    const subRes = await apiRequest(baseUrl, 'GET', '/business/subscription-billing', {
      token: ownerAToken,
    });
    record(
      'Features',
      'Subscription Billing Endpoint',
      subRes.status === 200 && Boolean(subRes.data?.quote) && subRes.data?.business?.id === businessA.id,
      `HTTP ${subRes.status}, status=${subRes.data?.business?.subscriptionStatus}`
    );

    const smsQuotaRes = await apiRequest(baseUrl, 'POST', '/business/sms-quota-request', {
      token: ownerAToken,
      body: { amount: 100 },
    });
    record(
      'Features',
      'SMS Quota Manual Request Disabled',
      smsQuotaRes.status === 410,
      `HTTP ${smsQuotaRes.status}`
    );

    const smsInventoryRes = await apiRequest(baseUrl, 'GET', '/business/sms-inventory?qty=1', {
      token: ownerAToken,
    });
    record(
      'Features',
      'SMS Inventory Check Endpoint',
      smsInventoryRes.status === 200 && typeof smsInventoryRes.data?.availableQty === 'number',
      `HTTP ${smsInventoryRes.status}, available=${smsInventoryRes.data?.availableQty}`
    );

    const supportPostRes = await apiRequest(baseUrl, 'POST', '/business/contact-admin', {
      token: ownerAToken,
      body: { message: 'בדיקת בידוד פניות תמיכה' },
    });
    const supportThreadRes = await apiRequest(baseUrl, 'GET', '/business/support-thread', {
      token: ownerAToken,
    });
    const supportOtherRes = await apiRequest(baseUrl, 'GET', '/business/support-thread', {
      token: ownerBToken,
    });
    const supportIsolated =
      supportPostRes.status === 200 &&
      supportThreadRes.status === 200 &&
      (supportThreadRes.data?.messages?.length || 0) > 0 &&
      supportOtherRes.status === 200 &&
      (supportOtherRes.data?.messages?.length || 0) === 0;
    record(
      'Features',
      'Support Chat Retrieval + Multi-Tenant Isolation',
      supportIsolated,
      `businessA msgs=${supportThreadRes.data?.messages?.length ?? 0}, businessB msgs=${supportOtherRes.data?.messages?.length ?? 0}`
    );

    const createInvoiceRes = await apiRequest(baseUrl, 'POST', '/invoices/create', {
      token: ownerAToken,
      body: {
        clientName: 'לקוח חשבונית בדיקה',
        serviceName: 'תספורת בדיקה',
        amount: 120,
        paymentMethod: 'מזומן',
      },
    });
    const invoiceId = Number(createInvoiceRes.data?.invoice?.id || 0);
    const listInvoicesRes = await apiRequest(baseUrl, 'GET', '/invoices/my', {
      token: ownerAToken,
    });
    const idorInvoiceLink = await apiRequest(baseUrl, 'POST', `/invoices/${invoiceId}/payment-link`, {
      token: ownerBToken,
    });
    record(
      'Features',
      'Invoices Create, List (Paginated) & Cross-Tenant Block',
      createInvoiceRes.status === 201 &&
        Boolean(createInvoiceRes.data?.invoice?.digitalSeal) &&
        listInvoicesRes.status === 200 &&
        Boolean(listInvoicesRes.data?.pagination) &&
        idorInvoiceLink.status === 403,
      `create=${createInvoiceRes.status}, list=${listInvoicesRes.status}, idorLink=${idorInvoiceLink.status}`
    );

    // Unused variable guard (staffB was created to verify Business B fixture completeness)
    void staffB;
  } catch (err: any) {
    record('Fatal', 'Unhandled Verification Exception', false, err?.message || String(err));
    console.error(err);
  } finally {
    // ------------------------------------------------------------------
    // 5. Strict Cleanup of All Ephemeral Test Data
    // ------------------------------------------------------------------
    console.log('\n🧹 Cleaning up temporary verification data...');
    try {
      if (createdBusinessIds.length > 0) {
        await prisma.supportMessage.deleteMany({
          where: { thread: { businessId: { in: createdBusinessIds } } },
        });
        await prisma.supportThread.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await prisma.invoice.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await prisma.appointment.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await prisma.staff.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await prisma.service.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await prisma.business.deleteMany({
          where: { id: { in: createdBusinessIds } },
        });
      }
      if (createdUserIds.length > 0) {
        await prisma.notification.deleteMany({
          where: { userId: { in: createdUserIds } },
        });
        await prisma.favorite.deleteMany({
          where: { userId: { in: createdUserIds } },
        });
        await prisma.user.deleteMany({
          where: { id: { in: createdUserIds } },
        });
      }
      // Remove any admin notifications created by the ephemeral support/SMS-quota test
      await prisma.notification.deleteMany({
        where: { message: { contains: 'עסק אימות א' } },
      });
      console.log('✅ All temporary test records removed cleanly.');
    } catch (cleanupErr: any) {
      console.error('⚠️ Cleanup warning:', cleanupErr?.message || cleanupErr);
    }

    if (ephemeralServer) {
      await new Promise<void>((resolve) => ephemeralServer!.close(() => resolve()));
    }
    await prisma.$disconnect();
  }

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;

  console.log('\n================================================================');
  console.log(`📊 Verification Summary: ${passed} PASSED | ${failed} FAILED (Total: ${results.length})`);
  console.log('================================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

main();
