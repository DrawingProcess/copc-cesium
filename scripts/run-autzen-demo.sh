#!/bin/bash

# Run Autzen Stadium COPC Visualization Demo
# This script starts a local development server and opens the demo

set -e

echo "================================================"
echo "  Autzen Stadium COPC Visualization Demo"
echo "================================================"
echo ""

# Check if dependencies are installed
if [ ! -d "node_modules" ]; then
  echo "📦 Installing dependencies..."
  npm install
fi

# Check if build exists
if [ ! -d "dist" ]; then
  echo "🔨 Building library..."
  npm run build
fi

echo "✅ Starting development server..."
echo ""
echo "🌐 Demo URL: http://localhost:5173/demo/autzen.html"
echo ""
echo "📊 Dataset: https://s3.amazonaws.com/hobu-lidar/autzen-classified.copc.laz"
echo "   - Points: ~10.6 million"
echo "   - Size: 78 MB"
echo "   - Classifications: 21 categories"
echo "   - Coordinate System: NAD83 HARN Lambert Conformal Conic"
echo ""
echo "🎨 Color Modes:"
echo "   - Classification: View 21 object types (default)"
echo "   - RGB: True color from scanner"
echo "   - Intensity: Laser return intensity"
echo "   - Elevation: Height-based gradient"
echo ""
echo "⌨️  Press Ctrl+C to stop the server"
echo ""

# Start vite dev server
npm run dev
