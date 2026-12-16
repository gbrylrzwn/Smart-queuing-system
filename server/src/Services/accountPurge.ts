import prisma from '../Config/db';
import { invalidateUserAccess } from './userAccessCache';

/** מוחק חשבון משתמש ואת הנתונים שתלויים בו. לא נוגע בחשבון SUPER_ADMIN — הקורא בודק את התפקיד. */
export async function purgeUserAccount(userId: number): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const ownedBusinesses = await tx.business.findMany({
      where: { ownerId: userId },
      select: { id: true },
    });
    const businessIds = ownedBusinesses.map((business) => business.id);

    const ownedServices = businessIds.length
      ? await tx.service.findMany({
          where: { businessId: { in: businessIds } },
          select: { id: true },
        })
      : [];
    const serviceIds = ownedServices.map((service) => service.id);

    const ownedStaff = businessIds.length
      ? await tx.staff.findMany({
          where: { businessId: { in: businessIds } },
          select: { id: true },
        })
      : [];
    const staffIds = ownedStaff.map((member) => member.id);

    const appointmentFilters = [
      { clientId: userId },
      ...(businessIds.length ? [{ businessId: { in: businessIds } }] : []),
      ...(serviceIds.length ? [{ serviceId: { in: serviceIds } }] : []),
      ...(staffIds.length ? [{ staffId: { in: staffIds } }] : []),
    ];

    const doomedAppointments = await tx.appointment.findMany({
      where: { OR: appointmentFilters },
      select: { id: true },
    });
    const appointmentIds = doomedAppointments.map((appointment) => appointment.id);

    if (appointmentIds.length) {
      await tx.review.deleteMany({ where: { appointmentId: { in: appointmentIds } } });
    }
    await tx.review.deleteMany({
      where: {
        OR: [
          { clientId: userId },
          ...(businessIds.length ? [{ businessId: { in: businessIds } }] : []),
        ],
      },
    });

    const txAny = tx as any;
    if (typeof txAny.waitlist?.deleteMany === 'function') {
      await txAny.waitlist.deleteMany({
        where: {
          OR: [
            { clientId: userId },
            ...(businessIds.length ? [{ businessId: { in: businessIds } }] : []),
          ],
        },
      });
    }

    if (appointmentIds.length) {
      await tx.appointment.deleteMany({ where: { id: { in: appointmentIds } } });
    }

    const doomedPackages = await tx.clientPackage.findMany({
      where: {
        OR: [
          { clientId: userId },
          ...(businessIds.length ? [{ businessId: { in: businessIds } }] : []),
        ],
      },
      select: { id: true },
    });
    const packageIds = doomedPackages.map((pkg) => pkg.id);
    if (packageIds.length) {
      await tx.appointment.updateMany({
        where: { clientPackageId: { in: packageIds } },
        data: { clientPackageId: null },
      });
      await tx.clientPackage.deleteMany({ where: { id: { in: packageIds } } });
    }

    await tx.clientNote.deleteMany({
      where: {
        OR: [
          { clientId: userId },
          ...(businessIds.length ? [{ businessId: { in: businessIds } }] : []),
        ],
      },
    });
    await tx.signedForm.deleteMany({
      where: {
        OR: [
          { clientId: userId },
          ...(businessIds.length ? [{ businessId: { in: businessIds } }] : []),
        ],
      },
    });
    await tx.notification.deleteMany({ where: { userId } });
    await tx.favorite.deleteMany({
      where: {
        OR: [
          { userId },
          ...(businessIds.length ? [{ businessId: { in: businessIds } }] : []),
        ],
      },
    });
    await tx.passkey.deleteMany({ where: { userId } });

    const aiTable = await tx.$queryRaw<Array<{ exists: boolean }>>`
      SELECT EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = 'AiConversation'
      ) AS exists
    `;
    if (aiTable[0]?.exists) {
      await tx.$executeRaw`DELETE FROM "AiConversation" WHERE "userId" = ${userId}`;
    }

    if (businessIds.length) {
      await tx.invoice.deleteMany({ where: { businessId: { in: businessIds } } });
      await tx.platformPayment.deleteMany({ where: { businessId: { in: businessIds } } });
      await tx.blockedTime.deleteMany({
        where: {
          OR: [
            { businessId: { in: businessIds } },
            ...(staffIds.length ? [{ staffId: { in: staffIds } }] : []),
          ],
        },
      });

      if (serviceIds.length) {
        await tx.review.deleteMany({
          where: { appointment: { serviceId: { in: serviceIds } } },
        });
        await tx.appointment.deleteMany({ where: { serviceId: { in: serviceIds } } });
        await tx.clientPackage.updateMany({
          where: { serviceId: { in: serviceIds } },
          data: { serviceId: null },
        });
        await tx.servicePackage.updateMany({
          where: { serviceId: { in: serviceIds } },
          data: { serviceId: null },
        });
        for (const serviceId of serviceIds) {
          await tx.service.update({
            where: { id: serviceId },
            data: { staff: { set: [] } },
          });
        }
      }

      await tx.clientPackage.updateMany({
        where: { servicePackage: { businessId: { in: businessIds } } },
        data: { servicePackageId: null },
      });
      await tx.servicePackage.deleteMany({ where: { businessId: { in: businessIds } } });

      if (staffIds.length) {
        await tx.appointment.updateMany({
          where: { staffId: { in: staffIds } },
          data: { staffId: null },
        });
        await tx.staffWorkingHours.deleteMany({ where: { staffId: { in: staffIds } } });
        await tx.staffBreak.deleteMany({ where: { staffId: { in: staffIds } } });
        await tx.staff.deleteMany({ where: { id: { in: staffIds } } });
      }

      await tx.service.deleteMany({ where: { businessId: { in: businessIds } } });
      await tx.workingHours.deleteMany({ where: { businessId: { in: businessIds } } });
      await tx.business.deleteMany({ where: { id: { in: businessIds } } });
    }

    await tx.staff.updateMany({
      where: { userId },
      data: { userId: null },
    });

    await tx.user.delete({ where: { id: userId } });
  }, { timeout: 20000 });

  invalidateUserAccess(userId);
}
