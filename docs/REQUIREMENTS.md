# Requirements (GSG Full Stack Take-Home)

Source: `GSG Take Home Assignment.pdf`. This file is the working copy; the PDF wins on conflict.

## Summary

Administrators of a private education business track **teachers** and their **classes**. No login/access control required.

## Hard constraints

1. Public GitHub repo. 2. (Optional) hosted web app + API. 3. README with: local run instructions, assumptions, hosted links, (optional) API design suggestions.
2. One language across FE and BE (**TypeScript**). 5. Node.js backend. 6. React frontend. 7. RDBMS recommended (**PostgreSQL**). 8. 3rd-party libs allowed. 9. Same user flows & input controls as Figma (not pixel-perfect). 10. (Optional) unit tests.
   Assessed holistically: readability, **secure coding**, structure (modularity, testability). **API may be hit by automated tests — follow the spec exactly.** (Optional) Postman collection.

## API contract

### 1. Register a teacher — `POST /api/teachers`

Headers `Content-Type: application/json` · Success **201**

```json
{
  "name": "Mary",
  "subject": "Mathematics",
  "email": "teachermary@gmail.com",
  "contactNumber": "68129414"
}
```

### 2. List teachers — `GET /api/teachers`

Success **200**

```json
{
  "data": [
    {
      "name": "Mary",
      "subject": "Mathematics",
      "email": "teachermary@gmail.com",
      "contactNumber": "68129414"
    },
    {
      "name": "Ken",
      "subject": "Mother Tongue Language",
      "email": "teacherken@gmail.com",
      "contactNumber": "61824191"
    }
  ]
}
```

### 3. Add a class with a form teacher — `POST /api/classes`

**A teacher can only be the form teacher of one class.** Headers `Content-Type: application/json` · Success **201**

```json
{ "level": "Primary 1", "name": "Class 1A", "teacherEmail": "teachermary@gmail.com" }
```

### 4. List classes — `GET /api/classes`

Success **200**

```json
{
  "data": [
    { "level": "Primary 1", "name": "Class 1A", "formTeacher": { "name": "Mary" } },
    { "level": "Primary 2", "name": "Class 2B", "formTeacher": { "name": "Ken" } }
  ]
}
```

### Errors (all endpoints)

Appropriate HTTP status (e.g. 400) and JSON body: `{ "error": "Some meaningful error message" }`

## Assumptions

| #   | Assumption                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Status               |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------- |
| A1  | Teacher email is unique (case-insensitive; trimmed and stored lower-cased). Duplicate → **409** `{ "error": "A teacher with email <email> already exists" }`.                                                                                                                                                                                                                                                                                                            | Confirmed 2026-12-14 |
| A2  | `POST /api/teachers` → **201** with the created teacher `{ name, subject, email, contactNumber }` (same shape as a list item).                                                                                                                                                                                                                                                                                                                                           | Confirmed 2026-12-14 |
| A3  | `teacherEmail` that matches no teacher → **400** `{ "error": "No teacher with email <email>" }` (invalid reference in the body, not a missing URL resource).                                                                                                                                                                                                                                                                                                             | Confirmed 2026-12-14 |
| A4  | Teacher already a form teacher → **409** `{ "error": "Teacher <email> is already the form teacher of another class" }`, enforced by the `classes_form_teacher_unique` index (race-safe).                                                                                                                                                                                                                                                                                 | Confirmed 2026-12-14 |
| A5  | `level` + `name` is unique per class → **409** `{ "error": "Class <name> in <level> already exists" }` (`classes_level_name_unique`).                                                                                                                                                                                                                                                                                                                                    | Confirmed 2026-12-14 |
| A6  | `contactNumber` is an 8-digit Singapore number starting with 6, 8 or 9 (`^[689]\d{7}$`); otherwise **400**.                                                                                                                                                                                                                                                                                                                                                              | Confirmed 2026-12-14 |
| A7  | `subject` must be one of `English Language`, `Mother Tongue Language`, `Mathematics`, `Science`, `Art`, `Music`, `Physical Education`, `Social Studies`, `Character and Citizenship Education` (the Figma list; changed from free text 2026-12-15). `level` must be one of `Primary 1` … `Primary 6`. Otherwise **400**.                                                                                                                                                 | Confirmed 2026-12-14 |
| A8  | Lists are ordered by insertion (id) order, oldest first, and unpaginated (spec shape has no paging metadata).                                                                                                                                                                                                                                                                                                                                                            | Confirmed 2026-12-14 |
| A9  | Unknown body fields are ignored (stripped).                                                                                                                                                                                                                                                                                                                                                                                                                              | Confirmed 2026-12-14 |
| A10 | Missing/wrong `Content-Type` on POST → **400** `{ "error": "Content-Type must be application/json" }`.                                                                                                                                                                                                                                                                                                                                                                   | Confirmed 2026-12-14 |
| A11 | `POST /api/classes` → **201** with the created class `{ level, name, formTeacher: { name } }` (same shape as a list item).                                                                                                                                                                                                                                                                                                                                               | Confirmed 2026-12-14 |
| A12 | `GET /api/teachers?available=true` → **200** `{ data: Teacher[] }` (same item shape and order as the normal list) with only teachers who are not yet the form teacher of a class, for the Add Class form's Form Teacher dropdown. `available=false` or no parameter → all teachers (spec contract unchanged). Any other value (including empty, upper case or repeated) → **400** `{ "error": "available: Must be true or false" }`. Other query parameters are ignored. | Confirmed 2026-12-15 |

## Figma

File: https://www.figma.com/design/ZVe0i7n0tpldUTCrw2oRPo/GSG-%E2%80%93-SWE-Task-(Take-Home)
See `gsg-frontend/docs/REQUIREMENTS.md` for screen node links.
