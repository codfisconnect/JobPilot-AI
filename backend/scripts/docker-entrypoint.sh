#!/bin/sh
# Pilot Mama backend entrypoint.
#
# Migrations are opt-in (RUN_MIGRATIONS=true) and intended for a single
# one-off job/step before a deploy, never for every serving instance:
# concurrent `prisma migrate deploy` runs can race on the same database.
set -eu

if [ "${RUN_MIGRATIONS:-false}" = "true" ]; then
  echo "RUN_MIGRATIONS=true: applying Prisma migrations (migrate deploy)..."
  ./node_modules/.bin/prisma migrate deploy
fi

exec "$@"
