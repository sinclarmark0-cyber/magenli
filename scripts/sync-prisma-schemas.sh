#!/bin/bash
# Synchronize Prisma schemas from backend (source of truth) to worker
# Use this when you've updated the backend schema and need to sync to worker

set -e

BACKEND_SCHEMA="apps/backend/prisma/schema.prisma"
WORKER_SCHEMA="apps/worker/prisma/schema.prisma"

echo "📋 Synchronizing Prisma schemas..."
echo "   Source: $BACKEND_SCHEMA (backend is source of truth)"
echo "   Target: $WORKER_SCHEMA"
echo ""

# Check if backend schema exists
if [ ! -f "$BACKEND_SCHEMA" ]; then
    echo "❌ Error: Backend schema not found at $BACKEND_SCHEMA"
    exit 1
fi

# Backup worker schema before overwriting
if [ -f "$WORKER_SCHEMA" ]; then
    BACKUP="$WORKER_SCHEMA.backup.$(date +%Y%m%d_%H%M%S)"
    cp "$WORKER_SCHEMA" "$BACKUP"
    echo "📦 Created backup: $BACKUP"
fi

# Copy backend schema to worker
cp "$BACKEND_SCHEMA" "$WORKER_SCHEMA"
echo "✅ Schema synchronized!"
echo ""
echo "Next steps:"
echo "  1. Review the changes: git diff $WORKER_SCHEMA"
echo "  2. Regenerate Prisma clients:"
echo "     cd apps/backend && pnpm prisma:generate"
echo "     cd apps/worker && pnpm prisma:generate"
echo "  3. Create and apply migrations if needed:"
echo "     cd apps/backend && pnpm prisma:migrate"
