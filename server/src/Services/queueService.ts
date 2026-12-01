// src/Services/queueService.ts
import prisma from '../Config/db';
import crypto from 'crypto';

export class QueueService {

  /**
   * עוזר אלגוריתמי: הופך שעה בפורמט סטרינג (HH:MM) למספר דקות כולל מתחילת היום
   * משמש לביצוע השוואות מתמטיות קלות בין זמנים (למשל: "09:30" הופך ל-570 דקות)
   */
  public static timeToMinutes(timeStr: string, asEnd = false): number {
    const minutes = QueueService.clockToMinutes(timeStr, asEnd);
    if (Number.isNaN(minutes)) {
       throw new Error(`Invalid time format: "${timeStr}". Expected HH:MM between 00:00 and 23:59.`);
    }
    return minutes;
  }

  public static isBeforeMinAdvance(dateStr: string, startTime: string, minAdvanceMinutes: number, now: Date = new Date()): boolean {
    const minutesAhead = Number(minAdvanceMinutes || 0);
    if (!Number.isFinite(minutesAhead) || minutesAhead <= 0) return false;

    const [year, month, day] = String(dateStr).split('-').map(Number);
    const [hours, mins] = String(startTime).split(':').map(Number);
    if (!year || !month || !day || Number.isNaN(hours) || Number.isNaN(mins)) return false;

    const start = new Date(year, month - 1, day, hours, mins, 0, 0);
    return start.getTime() < now.getTime() + minutesAhead * 60 * 1000;
  }

  /**
   * עוזר אלגוריתמי: הופך מספר דקות כולל חזרה לפורמט שעון סטנדרטי (HH:MM)
   */
  public static minutesToTime(minutes: number): string {
    // הגנה: בדיקה שמספר הדקות אינו שלילי ואינו חורג מטווח הדקות של יממה (0 עד 1439)
    if (minutes < 0 || minutes >= 1440 || isNaN(minutes)) {
      throw new Error(`Invalid minutes value: ${minutes}. Expected a number between 0 and 1439.`);
    }

    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  }

   
  private static async computeSlotsForSchedule(
    schedule: { isOpen: boolean; openTime: string; closeTime: string } | null,
    breaks: { startTime: string; endTime: string }[],
    existingAppointments: { startTime: string; endTime: string }[],
    duration: number
  ): Promise<string[]> {
    if (!schedule || !schedule.isOpen) return [];

    const slots: string[] = [];
    const startTotalMinutes = QueueService.clockToMinutes(schedule.openTime);
    const endTotalMinutes = QueueService.clockToMinutes(schedule.closeTime, true);
    if (Number.isNaN(startTotalMinutes) || Number.isNaN(endTotalMinutes) || endTotalMinutes <= startTotalMinutes) {
      return [];
    }

    // איחוד כל הזמנים החסומים של העובד (תורים קיימים + כל ההפסקות שלו באותו יום)
    const blockedIntervals = [
      ...existingAppointments.map(a => ({ start: a.startTime, end: a.endTime, isBreak: false })),
      ...breaks.map(b => ({ start: b.startTime, end: b.endTime, isBreak: true }))
    ];

    let currentTotal = startTotalMinutes;

    while (currentTotal + duration <= endTotalMinutes) {
      const currentEndTotal = currentTotal + duration;
      let isAvailable = true;
      let jumpToMinutes: number | null = null;

      for (const block of blockedIntervals) {
        const bStartTotal = QueueService.clockToMinutes(block.start);
        const bEndTotal = QueueService.clockToMinutes(block.end, true);
        if (Number.isNaN(bStartTotal) || Number.isNaN(bEndTotal)) continue;

        if (currentTotal < bEndTotal && currentEndTotal > bStartTotal) {
          isAvailable = false;
          if (block.isBreak) {
            jumpToMinutes = bEndTotal;
          }
          break;
        }
      }

      if (!isAvailable && jumpToMinutes !== null && jumpToMinutes > currentTotal) {
        currentTotal = jumpToMinutes;
        continue;
      }

      if (isAvailable) {
        const hourStr = String(Math.floor(currentTotal / 60)).padStart(2, '0');
        const minStr = String(currentTotal % 60).padStart(2, '0');
        slots.push(`${hourStr}:${minStr}`);
      }

      currentTotal += duration;
    }

    return slots;
  }
  private static canMemberPerformServices(member: any, reqServiceIds: number[]): boolean {
    if (!member.services || member.services.length === 0) return true;
    const memberServiceIds = member.services.map((s: any) => s.id);
    return reqServiceIds.every(id => memberServiceIds.includes(Number(id)));
  }

  
  public static async getAvailableSlots(
    businessId: number,
    serviceIds: number[],
    dateStr: string,
    staffId?: number | null
  ): Promise<string[]> {
    const [year, month, day] = dateStr.split('-').map(Number);
    const targetDate = new Date(year, month - 1, day, 12, 0, 0);
    const dayOfWeek = targetDate.getDay();

    const startOfDay = new Date(year, month - 1, day);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(year, month - 1, day, 23, 59, 59, 999);

    // 1. בדיקת שעות הפעילות הכלליות של העסק ליום זה
    const businessHours = await prisma.workingHours.findFirst({
      where: { businessId, day: dayOfWeek }
    });

    if (!businessHours || !businessHours.isOpen) {
      throw new Error('BUSINESS_CLOSED_TODAY');
    }

    // שליפת חסימות זמן וימי חופשה לאותו יום, כולל תאריכים שנשמרו בחצות מקומית או UTC
    const dayBlockedTimes = await prisma.blockedTime.findMany({
      where: {
        businessId,
        date: { gte: startOfDay, lte: endOfDay }
      }
    });

    const businessClosedAllDay = dayBlockedTimes.some((block) =>
      block.staffId === null && block.startTime <= '00:00' && block.endTime >= '23:59'
    );
    if (businessClosedAllDay) {
      throw new Error('BUSINESS_CLOSED_TODAY');
    }

    // 2. סכימת משך הטיפול הכולל של כל השירותים שנבחרו
    const services = await prisma.service.findMany({
      where: { id: { in: serviceIds } }
    });
    const duration = services.length > 0
      ? services.reduce((sum, srv) => sum + srv.durationMinutes, 0)
      : 30;

    // 3. שליפת אנשי הצוות בעסק כולל המשמרות, ההפסקות והשירותים שלהם
    const allStaff = await prisma.staff.findMany({
      where: { businessId },
      include: {
        workingHours: { where: { day: dayOfWeek } },
        breaks: { where: { day: dayOfWeek } },
        services: { select: { id: true } }
      }
    });

    // מצב א: עסק ללא אנשי צוות רשומים כלל
    if (allStaff.length === 0) {
      const apps = await prisma.appointment.findMany({
        where: { businessId, date: startOfDay, NOT: { status: 'CANCELED' } },
        select: { startTime: true, endTime: true }
      });
      const generalBlocks = dayBlockedTimes.map(b => ({ startTime: b.startTime, endTime: b.endTime }));
      return this.computeSlotsForSchedule(businessHours, generalBlocks, apps, duration);
    }

    // מצב ב: נבחר עובד ספציפי
    if (staffId) {
      const member = allStaff.find(s => s.id === Number(staffId));
      if (!member) return [];
      if (!this.canMemberPerformServices(member, serviceIds)) return [];

      const memberSchedule = member.workingHours.length > 0 ? member.workingHours[0] : businessHours;
      if (!memberSchedule.isOpen) return [];

      const memberApps = await prisma.appointment.findMany({
        where: {
          businessId,
          date: startOfDay,
          NOT: { status: 'CANCELED' },
          OR: [{ staffId: member.id }, { staffId: null }]
        },
        select: { startTime: true, endTime: true }
      });

      const memberBlocks = dayBlockedTimes
        .filter(b => b.staffId === null || b.staffId === member.id)
        .map(b => ({ startTime: b.startTime, endTime: b.endTime }));

      return this.computeSlotsForSchedule(memberSchedule, [...member.breaks, ...memberBlocks], memberApps, duration);
    }

    // מצב ג: נבחר "הראשון שמתפנה" (staffId לא סופק)
    const combinedSlotsSet = new Set<string>();

    for (const member of allStaff) {
      if (!this.canMemberPerformServices(member, serviceIds)) continue;
      const memberSchedule = member.workingHours.length > 0 ? member.workingHours[0] : businessHours;
      if (!memberSchedule.isOpen) continue;

      const memberApps = await prisma.appointment.findMany({
        where: {
          businessId,
          date: startOfDay,
          NOT: { status: 'CANCELED' },
          OR: [{ staffId: member.id }, { staffId: null }]
        },
        select: { startTime: true, endTime: true }
      });

      const memberBlocks = dayBlockedTimes
        .filter(b => b.staffId === null || b.staffId === member.id)
        .map(b => ({ startTime: b.startTime, endTime: b.endTime }));

      const slotsForMember = await this.computeSlotsForSchedule(memberSchedule, [...member.breaks, ...memberBlocks], memberApps, duration);
      slotsForMember.forEach(s => combinedSlotsSet.add(s));
    }

    return Array.from(combinedSlotsSet).sort();
  }

  /**
   * קורא את שעות הפעילות והמשמרות העדכניות מהמסד ממש לפני יצירת תור.
   * OUTSIDE_BUSINESS_HOURS — השעה מחוץ לחלון העדכני.
   * STAFF_OFF_DAY — לעובד שנבחר אין משמרת ביום הזה.
   */
  public static async assertSlotInsideLiveHours(data: {
    businessId: number;
    serviceIds: number[];
    staffId?: number | null;
    dateStr: string;
    startTime: string;
  }): Promise<void> {
    const [year, month, day] = String(data.dateStr).split('-').map(Number);
    if (!year || !month || !day) {
      throw new Error('תאריך לא תקין.');
    }

    const dayOfWeek = new Date(year, month - 1, day, 12, 0, 0).getDay();
    const dayStart = new Date(year, month - 1, day, 0, 0, 0, 0);
    const dayEnd = new Date(year, month - 1, day, 23, 59, 59, 999);
    const dayBlockedTimes = await prisma.blockedTime.findMany({
      where: {
        businessId: data.businessId,
        date: { gte: dayStart, lte: dayEnd },
      },
    });
    const businessClosedAllDay = dayBlockedTimes.some((block) =>
      block.staffId === null && block.startTime <= '00:00' && block.endTime >= '23:59'
    );
    if (businessClosedAllDay) {
      throw new Error('BUSINESS_CLOSED_TODAY');
    }

    const services = await prisma.service.findMany({
      where: { id: { in: data.serviceIds } },
    });
    const duration = services.length > 0
      ? services.reduce((sum, service) => sum + service.durationMinutes, 0)
      : 30;

    const startMin = QueueService.clockToMinutes(data.startTime);
    if (Number.isNaN(startMin)) {
      throw new Error('OUTSIDE_BUSINESS_HOURS');
    }
    const endMin = startMin + duration;

    const businessHours = await prisma.workingHours.findFirst({
      where: { businessId: data.businessId, day: dayOfWeek },
    });

    const fitsWindow = (openTime: string, closeTime: string): boolean => {
      const open = QueueService.clockToMinutes(openTime);
      const close = QueueService.clockToMinutes(closeTime, true);
      if (Number.isNaN(open) || Number.isNaN(close)) return false;
      return startMin >= open && endMin <= close;
    };

    if (!businessHours || !businessHours.isOpen || !fitsWindow(businessHours.openTime, businessHours.closeTime)) {
      throw new Error('OUTSIDE_BUSINESS_HOURS');
    }

    const staff = await prisma.staff.findMany({
      where: { businessId: data.businessId },
      include: { workingHours: true, breaks: true },
    });

    const overlapsWindow = (startTime: string, endTime: string): boolean => {
      const blockStart = QueueService.clockToMinutes(startTime);
      const blockEnd = QueueService.clockToMinutes(endTime, true);
      if (Number.isNaN(blockStart) || Number.isNaN(blockEnd)) return false;
      return startMin < blockEnd && endMin > blockStart;
    };

    if (staff.length === 0) {
      const businessBlocks = dayBlockedTimes.filter((block) => block.staffId === null);
      if (businessBlocks.some((block) => overlapsWindow(block.startTime, block.endTime))) {
        throw new Error('BREAK_CONFLICT');
      }
      return;
    }

    const memberFits = (member: (typeof staff)[number]): boolean => {
      if (member.workingHours.length === 0) return true;
      const today = member.workingHours.find((hours) => hours.day === dayOfWeek);
      if (!today || !today.isOpen) return false;
      return fitsWindow(today.openTime, today.closeTime);
    };

    const memberAvailable = (member: (typeof staff)[number]): boolean => {
      if (!memberFits(member)) return false;
      if (member.breaks.some((brk) => brk.day === dayOfWeek && overlapsWindow(brk.startTime, brk.endTime))) {
        return false;
      }
      const blocks = dayBlockedTimes.filter((block) => block.staffId === null || block.staffId === member.id);
      if (blocks.some((block) => overlapsWindow(block.startTime, block.endTime))) {
        return false;
      }
      return true;
    };

    if (data.staffId) {
      const member = staff.find((item) => item.id === Number(data.staffId));
      if (!member) {
        throw new Error('איש הצוות שנבחר אינו קיים.');
      }
      if (member.workingHours.length > 0) {
        const today = member.workingHours.find((hours) => hours.day === dayOfWeek);
        if (!today || !today.isOpen) {
          throw new Error('STAFF_OFF_DAY');
        }
      }
      if (!memberFits(member)) {
        throw new Error('OUTSIDE_BUSINESS_HOURS');
      }
      if (!memberAvailable(member)) {
        throw new Error('BREAK_CONFLICT');
      }
      return;
    }

    if (!staff.some((member) => memberAvailable(member))) {
      throw new Error(staff.some((member) => memberFits(member)) ? 'BREAK_CONFLICT' : 'OUTSIDE_BUSINESS_HOURS');
    }
  }

  /**
   * דקות מתחילת היום. כש-asEnd פעיל, 00:00 ו-24:00 הם חצות של סוף היום (1440) ולא תחילת היום.
   */
  public static clockToMinutes(timeStr: string, asEnd = false): number {
    const match = String(timeStr || '').trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return Number.NaN;
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours < 0 || minutes < 0 || minutes > 59) {
      return Number.NaN;
    }
    if (hours === 24 && minutes === 0) return 1440;
    if (asEnd && hours === 0 && minutes === 0) return 1440;
    if (hours > 23) return Number.NaN;
    return hours * 60 + minutes;
  }

  public static async createAppointment(data: {
    userId: number;
    businessId: number;
    serviceId: number;
    serviceIds?: number[];
    staffId?: number | null;
    clientPackageId?: number | null;
    dateStr: string;
    startTime: string;
  }): Promise<any> {
    const { userId, businessId, serviceId, serviceIds, staffId, dateStr, startTime, clientPackageId } = data;
    const idsToCalc = serviceIds && serviceIds.length > 0 ? serviceIds : [Number(serviceId)];

    const [year, month, day] = dateStr.split('-').map(Number);
    const targetDate = new Date(year, month - 1, day);
    targetDate.setHours(0, 0, 0, 0);

    const [hours, minutes] = startTime.split(':').map(Number);

    // 1. הגנת קצה: חסימת קביעת תור לשעה שכבר עברה ביחס לזמן השרת
    const now = new Date();
    const appointmentStartDateTime = new Date(year, month - 1, day, hours, minutes, 0, 0);
    if (appointmentStartDateTime <= now) {
      throw new Error('לא ניתן לקבוע תור לשעה שכבר עברה.');
    }

    const businessPolicy = await prisma.business.findUnique({
      where: { id: businessId },
      select: { minAdvanceMinutes: true },
    });
    const minAdvanceMinutes = Number(businessPolicy?.minAdvanceMinutes || 0);
    if (QueueService.isBeforeMinAdvance(dateStr, startTime, minAdvanceMinutes, now)) {
      throw new Error(`TOO_SOON:${minAdvanceMinutes}`);
    }

    const services = await prisma.service.findMany({
      where: { id: { in: idsToCalc } }
    });

    if (services.length === 0) {
      throw new Error('The requested service was not found.');
    }

    const totalDuration = services.reduce((sum, srv) => sum + srv.durationMinutes, 0);
    const endMinutesTotal = hours * 60 + minutes + totalDuration;
    const endTimeStr = `${String(Math.floor(endMinutesTotal / 60)).padStart(2, '0')}:${String(endMinutesTotal % 60).padStart(2, '0')}`;

    const newStartTotal = hours * 60 + minutes;
    const newEndTotal = endMinutesTotal;

    // 2. אימות זמינות מלא מול כל האילוצים (שעות פתיחה, הפסקות, חסימות נקודתיות וחפיפות)
    const validSlots = await this.getAvailableSlots(businessId, idsToCalc, dateStr, staffId);
    if (!validSlots.includes(startTime)) {
      throw new Error('The requested time slot is no longer available.');
    }

    // 3. טרנזקציה אטומית למניעת מרוץ כפילויות (Race Condition) באותה שנייה
    return await prisma.$transaction(async (tx) => {
      const allStaff = await tx.staff.findMany({
        where: { businessId },
        include: { services: { select: { id: true } } }
      });

      let assignedStaffId: number | null = staffId ? Number(staffId) : null;
      let assignedStaffName: string | null = null;

      if (allStaff.length > 0) {
        if (assignedStaffId) {
          const member = allStaff.find(s => s.id === assignedStaffId);
          if (!member) throw new Error('איש הצוות שנבחר אינו קיים.');

          const memberApps = await tx.appointment.findMany({
            where: {
              businessId,
              date: targetDate,
              NOT: { status: 'CANCELED' },
              OR: [{ staffId: assignedStaffId }, { staffId: null }]
            }
          });

          const hasConflict = memberApps.some(app => {
            const aStart = QueueService.clockToMinutes(app.startTime);
            const aEnd = QueueService.clockToMinutes(app.endTime, true);
            if (Number.isNaN(aStart) || Number.isNaN(aEnd)) return false;
            return newStartTotal < aEnd && newEndTotal > aStart;
          });

          if (hasConflict) {
            throw new Error('The requested time slot is no longer available.');
          }

          assignedStaffName = member.name;
        } else {
          // מצב "הראשון שמתפנה": איתור עובד פנוי ומוסמך בתוך הטרנזקציה
          let availableMember = null;
          for (const member of allStaff) {
            if (!this.canMemberPerformServices(member, idsToCalc)) continue;
            const slots = await this.getAvailableSlots(businessId, idsToCalc, dateStr, member.id);
            if (slots.includes(startTime)) {
              availableMember = member;
              break;
            }
          }

          if (!availableMember) {
            throw new Error('The requested time slot is no longer available.');
          }

          assignedStaffId = availableMember.id;
          assignedStaffName = availableMember.name;
        }
      } else {
        const businessApps = await tx.appointment.findMany({
          where: { businessId, date: targetDate, NOT: { status: 'CANCELED' } }
        });

        const hasConflict = businessApps.some(app => {
          const aStart = QueueService.clockToMinutes(app.startTime);
          const aEnd = QueueService.clockToMinutes(app.endTime, true);
          if (Number.isNaN(aStart) || Number.isNaN(aEnd)) return false;
          return newStartTotal < aEnd && newEndTotal > aStart;
        });

        if (hasConflict) {
          throw new Error('The requested time slot is no longer available.');
        }
      }

           // 4. אימות וניכוי ניקוב מכרטיסיית לקוח בתוך הטרנזקציה האטומית
           let validatedPackageId: number | null = null;
           if (clientPackageId) {
             const pkg = await tx.clientPackage.findFirst({
               where: {
                 id: Number(clientPackageId),
                 clientId: userId,
                 businessId,
                 remainingSessions: { gt: 0 },
                 OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
               },
             });
     
             if (!pkg) {
               throw new Error('הכרטיסייה שנבחרה אינה תקפה, פגה תוקף או שנגמרו בה הניקובים.');
             }
     
             if (pkg.serviceId && !idsToCalc.map(Number).includes(pkg.serviceId)) {
               throw new Error('הכרטיסייה שנבחרה אינה תקפה עבור השירות שהוזמן.');
             }
     
             await tx.clientPackage.update({
               where: { id: pkg.id },
               data: { remainingSessions: { decrement: 1 } },
             });
     
             validatedPackageId = pkg.id;
           }
     
           return await tx.appointment.create({
             data: {
               clientId: userId,
               businessId,
               serviceId: Number(idsToCalc.at(0)),
               staffId: assignedStaffId,
               staffName: assignedStaffName,
               clientPackageId: validatedPackageId,
               date: targetDate,
               startTime,
               endTime: endTimeStr,
               status: 'CONFIRMED',
               confirmToken: crypto.randomUUID(),
             },
             include: {
               business: true,
               service: true,
               clientPackage: true,
             },
           });
     
    });
  }

  



   
  
}

