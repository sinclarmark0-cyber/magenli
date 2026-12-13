#!/bin/bash
# Validate that backend and worker Prisma schemas are synchronized
# This prevents schema drift between the two applications

set -e

# Get the directory where this script is located and go up one level to project root
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"

BACKEND_SCHEMA="$PROJECT_ROOT/apps/backend/prisma/schema.prisma"
WORKER_SCHEMA="$PROJECT_ROOT/apps/worker/prisma/schema.prisma"

echo "🔍 Checking Prisma schema synchronization..."
echo "   Backend: $BACKEND_SCHEMA"
echo "   Worker:  $WORKER_SCHEMA"
echo ""

if diff -q "$BACKEND_SCHEMA" "$WORKER_SCHEMA" > /dev/null; then
    echo "✅ Schemas are synchronized!"
    exit 0
else
    echo "❌ SCHEMA DRIFT DETECTED!"
    echo ""
    echo "The backend and worker Prisma schemas are not identical."
    echo "This can lead to subtle bugs and data inconsistencies."
    echo ""
    echo "Differences:"
    diff "$BACKEND_SCHEMA" "$WORKER_SCHEMA" || true
    echo ""
    echo "To fix: Ensure both schemas are identical, then run:"
    echo "  cd apps/backend && pnpm prisma:generate"
    echo "  cd apps/worker && pnpm prisma:generate"
    exit 1
fi
