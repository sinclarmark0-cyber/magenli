#!/bin/bash
set -e

# Colors for output
GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m' # No Color

echo -e "${BLUE}========================================${NC}"
echo -e "${BLUE}  Starting Development Environment${NC}"
echo -e "${BLUE}========================================${NC}\n"

# Check if .env.dev exists
if [ ! -f .env.dev ]; then
    echo -e "${RED}Error: .env.dev not found!${NC}"
    echo -e "${YELLOW}Creating .env.dev from template...${NC}"
    cp .env.dev .env.dev.example 2>/dev/null || true
    echo -e "${YELLOW}Please configure .env.dev with your API keys.${NC}"
    exit 1
fi

# Create necessary directories
echo -e "${BLUE}[1/4]${NC} Creating necessary directories..."
mkdir -p docker-data/db docker-data/media docker-data/baileys-auth docker-data/temp docker-data/logs/backend-dev
echo -e "${GREEN}✓ Directories created${NC}\n"

# Build shared package (required for TypeScript resolution)
echo -e "${BLUE}[2/4]${NC} Building shared package..."
if [ ! -d "packages/shared/dist" ] || [ -z "$(ls -A packages/shared/dist 2>/dev/null)" ]; then
    echo -e "${YELLOW}  Shared package not built, building now...${NC}"
    cd packages/shared
    pnpm install 2>/dev/null || true
    pnpm build
    cd ../..
    echo -e "${GREEN}✓ Shared package built${NC}\n"
else
    echo -e "${GREEN}✓ Shared package already built${NC}\n"
fi

# Build and start services
echo -e "${BLUE}[3/4]${NC} Building and starting Docker services..."
echo -e "${YELLOW}This may take a few minutes on first run...${NC}\n"
docker compose -f docker-compose.dev.yml up -d --build

echo -e "${GREEN}✓ Services started${NC}\n"

# Wait for services to be ready
echo -e "${BLUE}[4/4]${NC} Waiting for services to be ready..."
echo -e "${YELLOW}This may take 30-60 seconds...${NC}\n"

sleep 10

echo -e "\n${GREEN}========================================${NC}"
echo -e "${GREEN}  Development environment is running!${NC}"
echo -e "${GREEN}========================================${NC}\n"

# Show service status
echo -e "${BLUE}Service Status:${NC}"
docker compose -f docker-compose.dev.yml ps

echo -e "\n${BLUE}Access URLs:${NC}"
echo -e "  Frontend (via Caddy): ${GREEN}http://localhost:8080${NC}"
echo -e "  Frontend (direct Vite): ${GREEN}http://localhost:5173${NC}"
echo -e "  Backend API: ${GREEN}http://localhost:3001/api${NC}"
echo -e "  Backend Health: ${GREEN}http://localhost:3001/api/health${NC}"
echo -e "  Caddy Health: ${GREEN}http://localhost:8080/caddy-health${NC}"

echo -e "\n${BLUE}Debugger:${NC}"
echo -e "  Backend Node.js debugger: ${GREEN}localhost:9229${NC}"

echo -e "\n${YELLOW}Features:${NC}"
echo -e "  ✓ Hot-reload enabled for all services"
echo -e "  ✓ Source code changes auto-reload"
echo -e "  ✓ Vite HMR for instant frontend updates"
echo -e "  ✓ Node.js debugger available on port 9229"

echo -e "\n${YELLOW}Useful commands:${NC}"
echo -e "  View logs (all): ${BLUE}docker compose -f docker-compose.dev.yml logs -f${NC}"
echo -e "  View logs (backend): ${BLUE}docker compose -f docker-compose.dev.yml logs -f backend-dev${NC}"
echo -e "  View logs (worker): ${BLUE}docker compose -f docker-compose.dev.yml logs -f worker-dev${NC}"
echo -e "  View logs (frontend): ${BLUE}docker compose -f docker-compose.dev.yml logs -f frontend-dev${NC}"
echo -e "  Stop services: ${BLUE}./scripts/docker-dev-down.sh${NC}"
echo -e "  Restart services: ${BLUE}docker compose -f docker-compose.dev.yml restart${NC}\n"

# Follow logs
read -p "$(echo -e ${YELLOW}Do you want to follow the logs now? [y/N]: ${NC})" -n 1 -r
echo
if [[ $REPLY =~ ^[Yy]$ ]]; then
    docker compose -f docker-compose.dev.yml logs -f
fi
