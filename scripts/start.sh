#!/bin/sh
# Container entrypoint: apply the schema (non-destructive), seed characters, start Next.js.
set -e

if { [ -n "$ACCESS_CODES" ] || [ "$GUEST_MODE" = "true" ]; } && [ "${#SESSION_SECRET}" -lt 32 ]; then
  echo "SESSION_SECRET must be at least 32 characters when ACCESS_CODES or GUEST_MODE is set." >&2
  exit 1
fi

npx prisma db push --skip-generate
npx prisma db seed
exec npx next start -p "${PORT:-3000}"
