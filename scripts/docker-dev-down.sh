#!/bin/bash
set -e

# Colors for output
GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m' # No Color

echo -e "${BLUE}========================================${NC}"
echo -e "${BLUE}  Stopping Development Environment${NC}"
echo -e "${BLUE}========================================${NC}\n"

# Parse command line arguments
REMOVE_VOLUMES=false

while [[ $# -gt 0 ]]; do
    case $1 in
        -v|--volumes)
            REMOVE_VOLUMES=true
            shift
            ;;
        -h|--help)
            echo "Usage: $0 [OPTIONS]"
            echo ""
            echo "Options:"
            echo "  -v, --volumes    Remove volumes (WARNING: deletes dev data!)"
            echo "  -h, --help       Show this help message"
            echo ""
            echo "Examples:"
            echo "  $0                # Stop services only"
            echo "  $0 -v             # Stop services and remove volumes"
            exit 0
            ;;
        *)
            echo -e "${RED}Unknown option: $1${NC}"
            echo "Use -h or --help for usage information"
            exit 1
            ;;
    esac
done

# Check if services are running
if ! docker compose -f docker-compose.dev.yml ps | grep -q "Up"; then
    echo -e "${YELLOW}No running services found.${NC}\n"
else
    # Stop services
    echo -e "${BLUE}Stopping Docker services...${NC}"
    docker compose -f docker-compose.dev.yml down
    echo -e "${GREEN}✓ Services stopped${NC}\n"
fi

# Remove volumes if requested
if [ "$REMOVE_VOLUMES" = true ]; then
    echo -e "${RED}WARNING: This will delete development Docker resources.${NC}"
    echo -e "${YELLOW}Note: ./docker-data/ bind mounts (db, media, baileys-auth) are NOT deleted automatically.${NC}\n"
    
    read -p "$(echo -e ${YELLOW}Are you sure you want to remove volumes? [y/N]: ${NC})" -n 1 -r
    echo
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        echo -e "${BLUE}Removing volumes...${NC}"
        docker compose -f docker-compose.dev.yml down -v
        echo -e "${GREEN}✓ Volumes removed${NC}\n"
    else
        echo -e "${YELLOW}Skipping volume removal${NC}\n"
    fi
else
    echo -e "${BLUE}Preserving volumes (data, media, sessions, node_modules)${NC}"
    echo -e "${GREEN}✓ Volumes preserved${NC}\n"
fi

echo -e "${GREEN}========================================${NC}"
echo -e "${GREEN}  Development environment stopped!${NC}"
echo -e "${GREEN}========================================${NC}\n"

if [ "$REMOVE_VOLUMES" = false ]; then
    echo -e "${BLUE}Data preserved in:${NC}"
    echo -e "  - ./docker-data/db/ (SQLite databases)"
    echo -e "  - ./docker-data/media/ (WhatsApp media)"
    echo -e "  - ./docker-data/baileys-auth/ (WhatsApp session files)"
    echo -e "  - ./docker-data/temp/ (Worker temp files)"
    echo -e "  - ./docker-data/logs/ (Application logs)"
    echo ""
fi

echo -e "${YELLOW}Next steps:${NC}"
echo -e "  Start dev environment: ${BLUE}./scripts/docker-dev-up.sh${NC}"
if [ "$REMOVE_VOLUMES" = false ]; then
    echo -e "  Remove volumes: ${BLUE}./scripts/docker-dev-down.sh --volumes${NC}"
fi
echo ""
