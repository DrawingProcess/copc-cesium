#!/bin/bash

# COPC-Cesium Quick Start Script
# Automates installation and a first run

set -e

echo "╔════════════════════════════════════════╗"
echo "║   COPC-Cesium Quick Start              ║"
echo "╚════════════════════════════════════════╝"
echo ""

# Colors
GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# 1. Check Node.js version
echo -e "${BLUE}[1/5] Checking Node.js version...${NC}"
NODE_VERSION=$(node --version)
echo "✓ Node.js version: $NODE_VERSION"
echo ""

# 2. Install dependencies
echo -e "${BLUE}[2/5] Installing dependencies...${NC}"
if [ ! -d "node_modules" ]; then
    echo "Installing npm packages..."
    npm install
    echo -e "${GREEN}✓ Dependencies installed${NC}"
else
    echo "✓ Dependencies already installed"
fi
echo ""

# 3. Check TypeScript
echo -e "${BLUE}[3/5] Checking TypeScript...${NC}"
npx tsc --version
echo ""

# 4. Build
echo -e "${BLUE}[4/5] Building library...${NC}"
if [ ! -d "dist" ]; then
    echo "Building for the first time..."
    npm run build
    echo -e "${GREEN}✓ Build complete${NC}"
else
    echo "Skipping build (dist/ exists)"
    echo "To rebuild, run: npm run build"
fi
echo ""

# 5. Done - next steps
echo -e "${BLUE}[5/5] Setup complete!${NC}"
echo ""
echo "╔════════════════════════════════════════╗"
echo "║          Next Steps                    ║"
echo "╚════════════════════════════════════════╝"
echo ""
echo "📝 Start the dev server:"
echo -e "   ${GREEN}npm run dev${NC}"
echo ""
echo "🔨 Build the library:"
echo -e "   ${GREEN}npm run build${NC}"
echo ""
echo "🧪 Run tests:"
echo -e "   ${GREEN}npm test${NC}"
echo ""
echo "📚 Read the docs:"
echo "   - README.md (overview)"
echo "   - SETUP.md (detailed guide)"
echo "   - API.md (API reference)"
echo ""
echo "🚀 Run an example:"
echo "   1. npm run dev"
echo "   2. Open http://localhost:5173/autzen.html in your browser"
echo ""
