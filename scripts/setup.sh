#!/bin/bash

# COPC-Cesium Setup Script
# Installs dependencies and sets up development environment

set -e

echo "================================"
echo "COPC-Cesium Setup"
echo "================================"
echo ""

# Check if npm is installed
if ! command -v npm &> /dev/null; then
    echo "Error: npm is not installed"
    echo "Please install Node.js and npm first"
    exit 1
fi

echo "Node version: $(node --version)"
echo "npm version: $(npm --version)"
echo ""

# Install dependencies
echo "Installing dependencies..."
npm install

echo ""
echo "================================"
echo "Setup complete!"
echo "================================"
echo ""
echo "Next steps:"
echo "  1. npm run build    - Build the library"
echo "  2. npm run dev      - Start development server"
echo "  3. npm test         - Run tests"
echo ""
