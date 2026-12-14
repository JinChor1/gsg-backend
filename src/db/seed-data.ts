/**
 * Sample data from the assignment PDF (docs/REQUIREMENTS.md). Written as raw
 * request bodies: seed.ts runs them through the API's own Zod schemas, so the
 * seed can never insert something POST /api/teachers or /api/classes would reject.
 * Order matters: lists are returned in insertion (id) order.
 */
export const SEED_TEACHERS: readonly unknown[] = [
  {
    name: 'Mary',
    subject: 'Mathematics',
    email: 'teachermary@gmail.com',
    contactNumber: '68129414',
  },
  {
    name: 'Ken',
    subject: 'Mother Tongue Language',
    email: 'teacherken@gmail.com',
    contactNumber: '61824191',
  },
]

export const SEED_CLASSES: readonly unknown[] = [
  { level: 'Primary 1', name: 'Class 1A', teacherEmail: 'teachermary@gmail.com' },
  { level: 'Primary 2', name: 'Class 2B', teacherEmail: 'teacherken@gmail.com' },
]
