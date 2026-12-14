---
name: api-contract-check
description: Verify the running API matches the assignment contract exactly (paths, status codes, response shapes, error format). Use before submitting, after endpoint changes, or when asked whether the API meets the spec.
---

# API contract check

Requires `npm run db:up`, `npm run db:migrate`, `npm run dev`. Use a fresh DB or unique emails.

Run and compare with `docs/REQUIREMENTS.md`:

```bash
B=http://localhost:3000/api
curl -s -w ' %{http_code}\n' -X POST $B/teachers -H 'Content-Type: application/json' -d '{"name":"Mary","subject":"Mathematics","email":"teachermary@gmail.com","contactNumber":"68129414"}'   # 201
curl -s -w ' %{http_code}\n' $B/teachers                                                       # 200 { data: [{ name, subject, email, contactNumber }] }
curl -s -w ' %{http_code}\n' -X POST $B/classes -H 'Content-Type: application/json' -d '{"level":"Primary 1","name":"Class 1A","teacherEmail":"teachermary@gmail.com"}'   # 201
curl -s -w ' %{http_code}\n' $B/classes                                                        # 200 { data: [{ level, name, formTeacher: { name } }] }
# Errors → JSON { "error": "..." } with 4xx:
curl -s -w ' %{http_code}\n' -X POST $B/classes -H 'Content-Type: application/json' -d '{"level":"Primary 2","name":"Class 2B","teacherEmail":"teachermary@gmail.com"}'   # 409 already form teacher
curl -s -w ' %{http_code}\n' -X POST $B/teachers -H 'Content-Type: application/json' -d '{"name":""}'   # 400
curl -s -w ' %{http_code}\n' -X POST $B/teachers -H 'Content-Type: application/json' -d '{bad'          # 400
```

Report a table: request, expected, actual, pass/fail. Any extra/missing response field is a failure.
