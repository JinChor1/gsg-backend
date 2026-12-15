import { DrizzleQueryError } from 'drizzle-orm'
import {
  isNotNullViolation,
  isUniqueViolation,
  pgErrorCode,
  PG_NOT_NULL_VIOLATION,
  PG_UNIQUE_VIOLATION,
} from './pg-errors.js'

const unique = (constraint?: string) =>
  Object.assign(new Error('duplicate key'), { code: PG_UNIQUE_VIOLATION, constraint })
/** Driver error wrapped the way Drizzle does it. */
const wrap = (cause: Error) => new DrizzleQueryError('insert into "t" values ($1)', ['v'], cause)

describe('isUniqueViolation', () => {
  it('uses SQLSTATE 23505', () => {
    expect(PG_UNIQUE_VIOLATION).toBe('23505')
  })

  it.each<[string, unknown, string | undefined, boolean]>([
    ['top-level, any constraint', unique('x'), undefined, true],
    ['top-level, matching constraint', unique('x'), 'x', true],
    ['top-level, other constraint', unique('y'), 'x', false],
    ['in .cause, any constraint', wrap(unique('x')), undefined, true],
    ['in .cause, matching constraint', wrap(unique('x')), 'x', true],
    ['in .cause, other constraint', wrap(unique('y')), 'x', false],
    ['other code', { code: '23503', constraint: 'x' }, 'x', false],
    ['other code in .cause', { cause: { code: '23503', constraint: 'x' } }, undefined, false],
    ['numeric code', { code: 23505, constraint: 'x' }, 'x', false],
    ['cause nested two levels deep', { cause: { cause: unique('x') } }, 'x', false],
    ['non-object cause', { cause: '23505' }, undefined, false],
    ['plain Error', new Error('boom'), undefined, false],
    ['null', null, undefined, false],
    ['undefined', undefined, undefined, false],
    ['string', '23505', undefined, false],
    ['number', 23505, undefined, false],
  ])('%s → %p', (_label, err, constraint, expected) => {
    expect(isUniqueViolation(err, constraint)).toBe(expected)
  })
})

describe('pgErrorCode', () => {
  it.each<[string, unknown, string | undefined]>([
    ['top-level', { code: '22021' }, '22021'],
    ['alphanumeric SQLSTATE', { code: '22P02' }, '22P02'],
    ['in DrizzleQueryError.cause', wrap(Object.assign(new Error('x'), { code: '23505' })), '23505'],
    ['plain object cause', { cause: { code: '42P01' } }, '42P01'],
    ['top-level wins over cause', { code: '22001', cause: { code: '23505' } }, '22001'],
    [
      'invalid top-level falls back to cause',
      { code: 'ECONNRESET', cause: { code: '08006' } },
      '08006',
    ],
    ['Node errno code', Object.assign(new Error('x'), { code: 'ECONNREFUSED' }), undefined],
    ['5-letter Node code (EPIPE) is SQLSTATE-shaped', { code: 'EPIPE' }, 'EPIPE'],
    ['lower-case', { code: '22p02' }, undefined],
    ['too short', { code: '2202' }, undefined],
    ['too long', { code: '220211' }, undefined],
    ['numeric', { code: 22021 }, undefined],
    ['no code', new Error('x'), undefined],
    ['cause nested two levels deep', { cause: { cause: { code: '22021' } } }, undefined],
    ['null', null, undefined],
    ['undefined', undefined, undefined],
    ['string', '22021', undefined],
  ])('%s → %p', (_label, err, expected) => {
    expect(pgErrorCode(err)).toBe(expected)
  })
})

describe('isNotNullViolation', () => {
  const notNull = (column?: string) =>
    Object.assign(new Error('null value in column'), { code: PG_NOT_NULL_VIOLATION, column })

  it('uses SQLSTATE 23502', () => {
    expect(PG_NOT_NULL_VIOLATION).toBe('23502')
  })

  it.each<[string, unknown, string | undefined, boolean]>([
    ['top-level, any column', notNull('form_teacher_id'), undefined, true],
    ['top-level, matching column', notNull('form_teacher_id'), 'form_teacher_id', true],
    ['top-level, other column', notNull('name'), 'form_teacher_id', false],
    ['top-level, no column reported', notNull(), 'form_teacher_id', false],
    ['in DrizzleQueryError.cause, any column', wrap(notNull('x')), undefined, true],
    [
      'in DrizzleQueryError.cause, matching',
      wrap(notNull('form_teacher_id')),
      'form_teacher_id',
      true,
    ],
    ['in DrizzleQueryError.cause, other column', wrap(notNull('name')), 'form_teacher_id', false],
    ['unique violation', unique('form_teacher_id'), undefined, false],
    ['unique violation with matching column', { code: '23505', column: 'c' }, 'c', false],
    [
      'other code in cause',
      wrap(Object.assign(new Error('x'), { code: '23503', column: 'c' })),
      'c',
      false,
    ],
    ['column only matches on constraint field', { code: '23502', constraint: 'c' }, 'c', false],
    ['cause nested two levels deep', { cause: { cause: notNull('c') } }, 'c', false],
    ['plain Error', new Error('boom'), undefined, false],
    ['null', null, undefined, false],
    ['undefined', undefined, undefined, false],
    ['string', '23502', undefined, false],
  ])('%s → %p', (_label, err, column, expected) => {
    expect(isNotNullViolation(err, column)).toBe(expected)
  })
})
