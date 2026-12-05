// Seed data for a clinic.
//
//   npm run db:seed
//
// Always creates: roles, business settings and one administrator.
// Demo data (departments, doctors, services, patients, appointments) is
// created only when the database has no doctors yet, and never when
// NODE_ENV=production unless SEED_DEMO=true is set.
//
// Administrator credentials come from SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD
// (required in production; development falls back to the demo login below).
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { DateTime } from 'luxon';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const isProd = process.env.NODE_ENV === 'production';
const ROUNDS = Number(process.env.BCRYPT_ROUNDS || 12);
const TZ = 'Asia/Kolkata';
const SETTINGS_ID = '00000000-0000-0000-0000-000000000001';

const DEMO = {
  admin: { email: 'admin@citycare.test', password: 'Admin@123' },
  doctorPassword: 'Doctor@123',
  patientPassword: 'Patient@123',
};

// Small deterministic random generator, so every seed run looks the same.
let state = 20261205;
const random = () => {
  state = (state * 1664525 + 1013904223) % 4294967296;
  return state / 4294967296;
};

const DEPARTMENTS = [
  { name: 'General Medicine', description: 'Primary care, fevers, infections and routine health concerns.' },
  { name: 'Cardiology', description: 'Heart and blood-pressure care.' },
  { name: 'Dermatology', description: 'Skin, hair and nail conditions.' },
  { name: 'Paediatrics', description: 'Care for infants, children and teenagers.' },
  { name: 'Orthopaedics', description: 'Bones, joints and sports injuries.' },
  { name: 'Dental Care', description: 'Check-ups, cleaning and dental procedures.' },
];

const SERVICES = [
  { name: 'General Consultation', department: 'General Medicine', durationMinutes: 20, bufferMinutes: 5, price: 500, description: 'Consultation with a general physician for common illnesses and health advice.' },
  { name: 'Full Body Health Check', department: 'General Medicine', durationMinutes: 45, bufferMinutes: 15, price: 2500, description: 'Physical examination with a review of vitals and basic screening.' },
  { name: 'Cardiology Consultation', department: 'Cardiology', durationMinutes: 30, bufferMinutes: 10, price: 1200, description: 'Assessment of chest pain, palpitations, blood pressure and heart health.' },
  { name: 'ECG', department: 'Cardiology', durationMinutes: 15, bufferMinutes: 5, price: 400, description: 'Resting electrocardiogram with a doctor\'s interpretation.' },
  { name: 'Skin Consultation', department: 'Dermatology', durationMinutes: 20, bufferMinutes: 5, price: 800, description: 'Diagnosis and treatment plan for acne, rashes, allergies and hair loss.' },
  { name: 'Child Health Check-up', department: 'Paediatrics', durationMinutes: 30, bufferMinutes: 10, price: 700, description: 'Growth and development review for children, including feeding and sleep advice.' },
  { name: 'Vaccination Visit', department: 'Paediatrics', durationMinutes: 15, bufferMinutes: 5, price: 300, description: 'Scheduled childhood vaccination (vaccine cost not included).' },
  { name: 'Orthopaedic Consultation', department: 'Orthopaedics', durationMinutes: 30, bufferMinutes: 10, price: 1000, description: 'Evaluation of joint pain, back pain, fractures and sports injuries.' },
  { name: 'Dental Check-up', department: 'Dental Care', durationMinutes: 30, bufferMinutes: 10, price: 600, description: 'Examination of teeth and gums with treatment advice.' },
  { name: 'Teeth Cleaning', department: 'Dental Care', durationMinutes: 45, bufferMinutes: 15, price: 1500, description: 'Professional scaling and polishing.' },
];

const DOCTORS = [
  { firstName: 'Anita', lastName: 'Desai', email: 'anita.desai@citycare.test', phone: '+91 98200 11001', title: 'Consultant Physician', qualification: 'MBBS, MD (General Medicine)', bio: 'Fifteen years of experience in primary and preventive care.', services: ['General Consultation', 'Full Body Health Check'], start: '09:00', end: '17:00' },
  { firstName: 'Rohan', lastName: 'Kapoor', email: 'rohan.kapoor@citycare.test', phone: '+91 98200 11002', title: 'Consultant Cardiologist', qualification: 'MBBS, MD, DM (Cardiology)', bio: 'Special interest in hypertension and preventive cardiology.', services: ['Cardiology Consultation', 'ECG'], start: '10:00', end: '18:00' },
  { firstName: 'Meera', lastName: 'Iyer', email: 'meera.iyer@citycare.test', phone: '+91 98200 11003', title: 'Dermatologist', qualification: 'MBBS, MD (Dermatology)', bio: 'Treats acne, eczema, pigmentation and hair disorders.', services: ['Skin Consultation'], start: '09:00', end: '16:00' },
  { firstName: 'Arjun', lastName: 'Nair', email: 'arjun.nair@citycare.test', phone: '+91 98200 11004', title: 'Paediatrician', qualification: 'MBBS, MD (Paediatrics)', bio: 'Cares for newborns, children and adolescents.', services: ['Child Health Check-up', 'Vaccination Visit', 'General Consultation'], start: '09:00', end: '17:00' },
  { firstName: 'Kavita', lastName: 'Sharma', email: 'kavita.sharma@citycare.test', phone: '+91 98200 11005', title: 'Orthopaedic Surgeon', qualification: 'MBBS, MS (Orthopaedics)', bio: 'Focus on knee, shoulder and sports injuries.', services: ['Orthopaedic Consultation'], start: '11:00', end: '18:00' },
  { firstName: 'Farhan', lastName: 'Qureshi', email: 'farhan.qureshi@citycare.test', phone: '+91 98200 11006', title: 'Dental Surgeon', qualification: 'BDS, MDS', bio: 'General and cosmetic dentistry.', services: ['Dental Check-up', 'Teeth Cleaning'], start: '09:00', end: '17:00' },
];

const PATIENTS = [
  ['Priya', 'Menon', 'Female', 'O+', '1991-04-12'], ['Rahul', 'Mehta', 'Male', 'B+', '1985-11-03'],
  ['Sneha', 'Patil', 'Female', 'A+', '1996-07-22'], ['Vikram', 'Singh', 'Male', 'AB+', '1978-02-15'],
  ['Asha', 'Rao', 'Female', 'O-', '1969-09-30'], ['Imran', 'Khan', 'Male', 'B-', '1990-12-05'],
  ['Divya', 'Reddy', 'Female', 'A-', '2001-03-18'], ['Suresh', 'Pillai', 'Male', 'O+', '1958-06-25'],
  ['Neha', 'Gupta', 'Female', 'B+', '1988-01-09'], ['Karan', 'Malhotra', 'Male', 'A+', '1994-10-14'],
  ['Lakshmi', 'Venkatesh', 'Female', 'AB-', '1973-08-08'], ['Aditya', 'Joshi', 'Male', 'O+', '1999-05-27'],
];

const REASONS = ['Fever and body ache for three days', 'Routine follow-up', 'Persistent cough', 'Annual check-up', 'Knee pain while climbing stairs', 'Skin rash on the forearm', 'Toothache', 'Blood pressure review', null, null];
const CANCEL_REASONS = ['Feeling better', 'Travelling out of town', 'Schedule conflict at work', 'Booked by mistake'];

async function ensureBase() {
  for (const [name, description] of [
    ['ADMIN', 'Full access to the clinic administration'],
    ['EMPLOYEE', 'Doctor / practitioner'],
    ['CUSTOMER', 'Patient'],
  ]) {
    await prisma.role.upsert({ where: { name }, update: { description }, create: { name, description } });
  }

  await prisma.businessSettings.upsert({
    where: { id: SETTINGS_ID },
    update: {},
    create: {
      id: SETTINGS_ID,
      businessName: 'CityCare Clinic',
      address: '24 Residency Road, Bengaluru, Karnataka 560025',
      phone: '+91 80 4000 1234',
      email: 'care@citycare.test',
      timezone: TZ,
      currency: 'INR',
      workingHours: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ dayOfWeek, isOpen: dayOfWeek !== 0, open: '09:00', close: '18:00' })),
      cancellationPolicy:
        'Appointments can be cancelled or rescheduled free of charge up to 24 hours before the scheduled time. Later cancellations must be made by contacting the clinic directly.',
    },
  });

  const email = (process.env.SEED_ADMIN_EMAIL || (isProd ? '' : DEMO.admin.email)).toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD || (isProd ? '' : DEMO.admin.password);
  if (!email || !password) {
    throw new Error('Set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD to create the administrator in production.');
  }
  const role = await prisma.role.findUnique({ where: { name: 'ADMIN' } });
  const existing = await prisma.user.findUnique({ where: { email } });
  if (!existing) {
    await prisma.user.create({
      data: { email, passwordHash: await bcrypt.hash(password, ROUNDS), firstName: 'Clinic', lastName: 'Admin', phone: '+91 80 4000 1234', roleId: role.id },
    });
    console.log(`Administrator created: ${email}`);
  } else {
    console.log(`Administrator already exists: ${email}`);
  }
}

async function seedDemo() {
  const roles = Object.fromEntries((await prisma.role.findMany()).map((r) => [r.name, r.id]));
  const admin = await prisma.user.findFirst({ where: { roleId: roles.ADMIN } });
  const doctorHash = await bcrypt.hash(DEMO.doctorPassword, ROUNDS);
  const patientHash = await bcrypt.hash(DEMO.patientPassword, ROUNDS);

  const departments = {};
  for (const d of DEPARTMENTS) departments[d.name] = await prisma.serviceCategory.create({ data: d });

  const services = {};
  for (const { department, ...s } of SERVICES) {
    services[s.name] = await prisma.service.create({ data: { ...s, categoryId: departments[department].id } });
  }

  const doctors = [];
  for (const { services: offered, start, end, email, firstName, lastName, phone, ...profile } of DOCTORS) {
    const employee = await prisma.employee.create({
      data: {
        ...profile,
        user: { create: { email, passwordHash: doctorHash, firstName, lastName, phone, roleId: roles.EMPLOYEE } },
        services: { create: offered.map((name) => ({ serviceId: services[name].id })) },
        workingHours: {
          create: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
            dayOfWeek,
            isWorking: dayOfWeek !== 0,
            startTime: start,
            // shorter Saturdays
            endTime: dayOfWeek === 6 ? '14:00' : end,
          })),
        },
        breaks: { create: [1, 2, 3, 4, 5].map((dayOfWeek) => ({ dayOfWeek, startTime: '13:00', endTime: '14:00', label: 'Lunch break' })) },
      },
    });
    doctors.push({ employee, offered, start });
  }

  const patients = [];
  for (const [i, [firstName, lastName, gender, bloodGroup, dob]] of PATIENTS.entries()) {
    const customer = await prisma.customer.create({
      data: {
        gender,
        bloodGroup,
        dateOfBirth: new Date(`${dob}T00:00:00Z`),
        address: `${10 + i}, ${['MG Road', 'Indiranagar', 'Koramangala', 'Jayanagar'][i % 4]}, Bengaluru`,
        user: {
          create: {
            email: `${firstName}.${lastName}@example.test`.toLowerCase(),
            passwordHash: patientHash,
            firstName,
            lastName,
            phone: `+91 99000 22${String(100 + i)}`,
            roleId: roles.CUSTOMER,
          },
        },
      },
      include: { user: true },
    });
    patients.push(customer);
  }

  // One upcoming holiday and one special Sunday clinic, to show the features.
  const today = DateTime.now().setZone(TZ).startOf('day');
  const dateOnly = (dt) => new Date(`${dt.toISODate()}T00:00:00Z`);
  await prisma.employeeHoliday.create({
    data: { employeeId: doctors[1].employee.id, startDate: dateOnly(today.plus({ days: 20 })), endDate: dateOnly(today.plus({ days: 23 })), reason: 'Cardiology conference' },
  });
  let sunday = today.plus({ days: 7 });
  while (sunday.weekday !== 7) sunday = sunday.plus({ days: 1 });
  await prisma.employeeSpecialDay.create({
    data: { employeeId: doctors[0].employee.id, date: dateOnly(sunday), startTime: '10:00', endTime: '13:00', note: 'Sunday health camp' },
  });

  // Appointments from 60 days ago to 14 days ahead. Each doctor gets up to
  // three fixed start times per working day; patients are rotated so that
  // nobody is in two places at once.
  const SLOT_OFFSETS = [60, 150, 330]; // minutes after the doctor's start time (avoids 13:00–14:00)
  let counter = 0;
  let created = 0;
  for (let offset = -60; offset <= 14; offset += 1) {
    const day = today.plus({ days: offset });
    if (day.weekday === 7) continue; // Sunday
    for (const [di, doctor] of doctors.entries()) {
      for (const [si, minutes] of SLOT_OFFSETS.entries()) {
        if (day.weekday === 6 && si === 2) continue; // short Saturday
        if (random() < 0.45) continue; // not every slot is booked
        const [h, m] = doctor.start.split(':').map(Number);
        const start = day.set({ hour: h, minute: m }).plus({ minutes });
        if (offset === 0 && start <= DateTime.now()) continue;

        const service = services[doctor.offered[Math.floor(random() * doctor.offered.length)]];
        const patient = patients[(di + si * 7 + offset + 600) % patients.length];
        const past = offset < 0;
        const r = random();
        const status = past ? (r < 0.78 ? 'COMPLETED' : r < 0.9 ? 'CANCELLED' : 'NO_SHOW') : r < 0.6 ? 'CONFIRMED' : r < 0.92 ? 'PENDING' : 'CANCELLED';
        const online = random() < 0.3;
        const paid = status === 'COMPLETED' || (status === 'CONFIRMED' && online);
        const end = start.plus({ minutes: service.durationMinutes });
        const bookedAt = start.minus({ days: 2 + Math.floor(random() * 6) }).toJSDate();
        const name = `${patient.user.firstName} ${patient.user.lastName}`;
        counter += 1;

        await prisma.appointment.create({
          data: {
            reference: `APT-${start.toFormat('yyLLdd')}-D${String(counter).padStart(5, '0')}`,
            customerId: patient.id,
            employeeId: doctor.employee.id,
            serviceId: service.id,
            startTime: start.toJSDate(),
            endTime: end.toJSDate(),
            blockedUntil: end.plus({ minutes: service.bufferMinutes }).toJSDate(),
            status,
            durationMinutes: service.durationMinutes,
            bufferMinutes: service.bufferMinutes,
            price: service.price,
            contactName: name,
            contactPhone: patient.user.phone,
            contactEmail: patient.user.email,
            customerNotes: REASONS[Math.floor(random() * REASONS.length)],
            cancelReason: status === 'CANCELLED' ? CANCEL_REASONS[Math.floor(random() * CANCEL_REASONS.length)] : null,
            cancelledAt: status === 'CANCELLED' ? start.minus({ days: 1 }).toJSDate() : null,
            createdAt: bookedAt,
            statusHistory: {
              create: [
                { fromStatus: null, toStatus: 'PENDING', changedById: patient.userId, note: 'Booked online by the patient', createdAt: bookedAt },
                ...(status !== 'PENDING' && status !== 'CANCELLED'
                  ? [{ fromStatus: 'PENDING', toStatus: 'CONFIRMED', changedById: admin.id, createdAt: new Date(bookedAt.getTime() + 3_600_000) }]
                  : []),
                ...(status === 'COMPLETED' || status === 'NO_SHOW'
                  ? [{ fromStatus: 'CONFIRMED', toStatus: status, changedById: doctor.employee.userId, createdAt: end.toJSDate() }]
                  : []),
                ...(status === 'CANCELLED'
                  ? [{ fromStatus: 'PENDING', toStatus: 'CANCELLED', changedById: patient.userId, note: 'Cancelled by the patient', createdAt: start.minus({ days: 1 }).toJSDate() }]
                  : []),
              ],
            },
            payments: {
              create: {
                amount: service.price,
                method: online ? 'ONLINE' : 'CASH',
                provider: online ? 'razorpay' : null,
                providerPaymentId: online && paid ? `pay_DEMO${String(counter).padStart(8, '0')}` : null,
                status: paid ? 'PAID' : status === 'CANCELLED' ? 'CANCELLED' : 'PENDING',
                paidAt: paid ? (online ? bookedAt : start.toJSDate()) : null,
                note: online && paid ? 'Demo data – not a real Razorpay payment' : null,
              },
            },
          },
        });
        created += 1;
      }
    }
  }

  console.log(`Demo data created: ${DEPARTMENTS.length} departments, ${SERVICES.length} services, ${DOCTORS.length} doctors, ${PATIENTS.length} patients, ${created} appointments.`);
  console.log('Demo logins (development only):');
  console.log(`  Admin   : ${DEMO.admin.email} / ${DEMO.admin.password}`);
  console.log(`  Doctor  : ${DOCTORS[0].email} / ${DEMO.doctorPassword}`);
  console.log(`  Patient : priya.menon@example.test / ${DEMO.patientPassword}`);
}

try {
  await ensureBase();
  const wantDemo = !isProd || process.env.SEED_DEMO === 'true';
  const hasDoctors = (await prisma.employee.count()) > 0;
  if (!wantDemo) console.log('Production: demo data skipped (set SEED_DEMO=true to include it).');
  else if (hasDoctors) console.log('Demo data skipped: the database already contains doctors.');
  else await seedDemo();
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
