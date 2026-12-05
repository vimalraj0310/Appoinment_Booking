import { prisma } from '../../lib/prisma.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { pageArgs, pageMeta } from '../../lib/http.js';
import { mediaUrl } from '../settings/settings.service.js';

const include = {
  category: { select: { id: true, name: true, isActive: true } },
  employees: {
    where: { employee: { deletedAt: null } },
    select: {
      employee: {
        select: { id: true, title: true, isActive: true, user: { select: { firstName: true, lastName: true } } },
      },
    },
  },
};

export const serializeService = (s) => ({
  id: s.id,
  name: s.name,
  description: s.description,
  durationMinutes: s.durationMinutes,
  bufferMinutes: s.bufferMinutes,
  price: Number(s.price),
  imageId: s.imageId,
  imageUrl: mediaUrl(s.imageId),
  isActive: s.isActive,
  category: s.category ? { id: s.category.id, name: s.category.name } : null,
  employees: (s.employees ?? []).map(({ employee: e }) => ({
    id: e.id,
    name: `${e.user.firstName} ${e.user.lastName}`,
    title: e.title,
    isActive: e.isActive,
  })),
  createdAt: s.createdAt,
  updatedAt: s.updatedAt,
});

/* ----------------------------- categories ----------------------------- */

export async function listCategories({ includeInactive }) {
  const rows = await prisma.serviceCategory.findMany({
    where: { deletedAt: null, ...(includeInactive ? {} : { isActive: true }) },
    orderBy: { name: 'asc' },
    include: { _count: { select: { services: { where: { deletedAt: null } } } } },
  });
  return rows.map((c) => ({
    id: c.id,
    name: c.name,
    description: c.description,
    isActive: c.isActive,
    serviceCount: c._count.services,
  }));
}

async function assertCategoryNameFree(name, exceptId) {
  const clash = await prisma.serviceCategory.findFirst({
    where: { name: { equals: name, mode: 'insensitive' }, ...(exceptId ? { NOT: { id: exceptId } } : {}) },
  });
  if (clash) {
    throw conflict(
      clash.deletedAt
        ? 'A deleted department already uses this name. Choose a different name.'
        : 'A department with this name already exists.',
      'DUPLICATE',
    );
  }
}

export async function createCategory(data) {
  await assertCategoryNameFree(data.name);
  return prisma.serviceCategory.create({ data });
}

export async function updateCategory(id, data) {
  const existing = await prisma.serviceCategory.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw notFound('Department');
  await assertCategoryNameFree(data.name, id);
  return prisma.serviceCategory.update({ where: { id }, data });
}

export async function deleteCategory(id) {
  const existing = await prisma.serviceCategory.findFirst({
    where: { id, deletedAt: null },
    include: { _count: { select: { services: { where: { deletedAt: null } } } } },
  });
  if (!existing) throw notFound('Department');
  if (existing._count.services > 0) {
    throw conflict(
      `This department still has ${existing._count.services} service(s). Move or delete them first.`,
      'CATEGORY_IN_USE',
    );
  }
  await prisma.serviceCategory.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
}

/* ------------------------------ services ------------------------------ */

export async function listServices(q, { staff }) {
  const where = {
    deletedAt: null,
    ...(staff && q.includeInactive
      ? q.isActive === undefined
        ? {}
        : { isActive: q.isActive }
      : { isActive: true, OR: [{ categoryId: null }, { category: { isActive: true, deletedAt: null } }] }),
    ...(q.categoryId ? { categoryId: q.categoryId } : {}),
    ...(q.employeeId ? { employees: { some: { employeeId: q.employeeId } } } : {}),
    ...(q.search
      ? {
          AND: [
            {
              OR: [
                { name: { contains: q.search, mode: 'insensitive' } },
                { description: { contains: q.search, mode: 'insensitive' } },
                { category: { name: { contains: q.search, mode: 'insensitive' } } },
              ],
            },
          ],
        }
      : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.service.findMany({ where, include, orderBy: [{ [q.sortBy]: q.sortOrder }, { id: 'asc' }], ...pageArgs(q) }),
    prisma.service.count({ where }),
  ]);
  return { rows: rows.map(serializeService), meta: pageMeta(q, total) };
}

export async function getService(id, { staff }) {
  const s = await prisma.service.findFirst({
    where: { id, deletedAt: null, ...(staff ? {} : { isActive: true }) },
    include,
  });
  if (!s) throw notFound('Service');
  return serializeService(s);
}

async function assertRelations({ categoryId, imageId, employeeIds }) {
  if (categoryId) {
    const c = await prisma.serviceCategory.findFirst({ where: { id: categoryId, deletedAt: null } });
    if (!c) throw badRequest('Selected department does not exist.');
  }
  if (imageId) {
    const m = await prisma.mediaFile.findUnique({ where: { id: imageId }, select: { id: true } });
    if (!m) throw badRequest('Uploaded image was not found. Please upload it again.');
  }
  if (employeeIds?.length) {
    const count = await prisma.employee.count({ where: { id: { in: employeeIds }, deletedAt: null } });
    if (count !== new Set(employeeIds).size) throw badRequest('One or more selected doctors do not exist.');
  }
}

export async function createService({ employeeIds = [], ...data }) {
  await assertRelations({ ...data, employeeIds });
  const s = await prisma.service.create({
    data: {
      ...data,
      employees: { create: [...new Set(employeeIds)].map((employeeId) => ({ employeeId })) },
    },
    include,
  });
  return serializeService(s);
}

export async function updateService(id, { employeeIds, ...data }) {
  const existing = await prisma.service.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw notFound('Service');
  await assertRelations({ ...data, employeeIds });

  const s = await prisma.$transaction(async (tx) => {
    if (employeeIds) {
      await tx.employeeService.deleteMany({ where: { serviceId: id } });
      await tx.employeeService.createMany({
        data: [...new Set(employeeIds)].map((employeeId) => ({ employeeId, serviceId: id })),
      });
    }
    return tx.service.update({ where: { id }, data, include });
  });
  return serializeService(s);
}

export async function setServiceActive(id, isActive) {
  const existing = await prisma.service.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw notFound('Service');
  const s = await prisma.service.update({ where: { id }, data: { isActive }, include });
  return serializeService(s);
}

/** Soft delete. Refused while upcoming active appointments use the service. */
export async function deleteService(id) {
  const existing = await prisma.service.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw notFound('Service');
  const upcoming = await prisma.appointment.count({
    where: { serviceId: id, deletedAt: null, status: { in: ['PENDING', 'CONFIRMED'] }, startTime: { gt: new Date() } },
  });
  if (upcoming > 0) {
    throw conflict(
      `This service has ${upcoming} upcoming appointment(s). Deactivate it instead, or cancel those appointments first.`,
      'SERVICE_IN_USE',
    );
  }
  await prisma.service.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
}
