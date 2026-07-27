# COPC-Cesium Setup Guide

## Table of Contents
1. [Installation](#installation)
2. [Build](#build)
3. [Running the Dev Server](#running-the-dev-server)
4. [Production Build](#production-build)
5. [Testing](#testing)
6. [Usage Examples](#usage-examples)

---

## Installation

### 1. Prerequisites

```bash
# Confirm Node.js 18+ is installed
node --version  # v18.0.0 or later

# Confirm npm is installed
npm --version   # 9.0.0 or later
```

### 2. Install Dependencies

```bash
# Move into the project directory
cd copc-cesium

# Install dependencies
npm install

# Or use the setup script
chmod +x scripts/setup.sh
./scripts/setup.sh
```

Key packages installed:
- `cesium` (^1.115.0, peerDependency) - the CesiumJS library
- `copc` (^0.0.8) - COPC parsing library
- `proj4` (^2.9.2) - coordinate transformation
- `typescript` (^5.3.3) - TypeScript compiler
- `vite` (^5.0.12) - dev server
- `rollup` (^4.9.6) - bundler

---

## Build

### Build the Library

```bash
# Compile and bundle TypeScript
npm run build
```

Build output:
```
dist/
├── index.cjs          # CommonJS bundle
├── index.esm.js       # ES Module bundle
├── index.d.ts          # TypeScript type definitions
└── *.map                # Source maps
```

---

## Running the Dev Server

### 1. Start the Vite Dev Server

```bash
npm run dev
```

Output:
```
  VITE v5.0.12  ready in 543 ms

  ➜  Local:   http://localhost:5173/
  ➜  Network: use --host to expose
```

The browser opens automatically to `demo/autzen.html`.

### 2. Seeing Changes While Developing

- Auto-reloads on file changes
- Hot Module Replacement (HMR) support
- Live error overlay

---

## Production Build

### Building as an npm Package

```bash
# Build the library
npm run build

# Check package.json
cat package.json
```

### Using It in Another Project

```bash
# Install as a local package (for development/testing)
cd /path/to/your/project
npm install /path/to/copc-cesium

# Or after publishing to npm
npm install copc-cesium
```

---

## Testing

### Running Unit Tests

```bash
npm test
```

### Testing in a Browser

```bash
# 1. Build
npm run build

# 2. Start a simple HTTP server
npx http-server . -p 8080

# 3. Open in browser
# http://localhost:8080/examples/basic.html
```

---

## Usage Examples

### Basic Usage

```typescript
import { COPCPointCloudProvider } from 'copc-cesium';
import { Viewer } from 'cesium';

// Create a Cesium Viewer
const viewer = new Viewer('cesiumContainer');

// Create a COPC provider
const copcProvider = new COPCPointCloudProvider({
  url: 'https://example.com/data.copc.laz',
  colorMode: 'rgb',
  pointSize: 2
});

// Initialize and load
await copcProvider.initialize();
await copcProvider.loadRootNode();

// Add to the scene (pass getPrimitive()'s return value, not copcProvider itself)
viewer.scene.primitives.add(copcProvider.getPrimitive());

// Camera-based LOD/culling isn't automatic - drive it yourself every frame
viewer.scene.postRender.addEventListener(() => {
  copcProvider.update(viewer.scene.frameState);
});
```

### Using It Directly from HTML

```html
<!DOCTYPE html>
<html>
<head>
    <script src="https://cesium.com/downloads/cesiumjs/releases/1.115/Build/Cesium/Cesium.js"></script>
    <link href="https://cesium.com/downloads/cesiumjs/releases/1.115/Build/Cesium/Widgets/widgets.css" rel="stylesheet">
</head>
<body>
    <div id="cesiumContainer"></div>
    <script type="module">
        import { COPCPointCloudProvider } from './dist/index.esm.js';

        Cesium.Ion.defaultAccessToken = 'YOUR_TOKEN';
        const viewer = new Cesium.Viewer('cesiumContainer');

        const provider = new COPCPointCloudProvider({
            url: 'your-data.copc.laz'
        });

        await provider.initialize();
        await provider.loadRootNode();
        viewer.scene.primitives.add(provider.getPrimitive());

        viewer.scene.postRender.addEventListener(() => {
          provider.update(viewer.scene.frameState);
        });
    </script>
</body>
</html>
```

---

## Guides by Scenario

### Scenario 1: Testing a Local COPC File

```bash
# 1. Prepare test data
mkdir -p public/data
# Copy your COPC file into public/data/

# 2. Start the dev server
npm run dev

# 3. In the browser
# Point the url option at: /data/your-file.copc.laz
```

### Scenario 2: Streaming a Remote COPC File

```javascript
const provider = new COPCPointCloudProvider({
  url: 'https://s3.amazonaws.com/bucket/data.copc.laz',
  maximumScreenSpaceError: 8,  // higher quality
  workerUrl: new URL('../src/workers/laz-decoder.worker.ts', import.meta.url)
});
```

### Scenario 3: Rendering with Different Styles

```javascript
// RGB color
const rgbProvider = new COPCPointCloudProvider({
  url: 'data.copc.laz',
  colorMode: 'rgb'
});

// Elevation-based color
const elevProvider = new COPCPointCloudProvider({
  url: 'data.copc.laz',
  colorMode: 'elevation'
});

// Classification color
const classProvider = new COPCPointCloudProvider({
  url: 'data.copc.laz',
  colorMode: 'classification'
});
```

---

## Troubleshooting

### `npm install` fails

```bash
# Clear the cache and retry
npm cache clean --force
rm -rf node_modules package-lock.json
npm install
```

### Build errors

```bash
# Check the TypeScript version
npx tsc --version

# Check tsconfig.json
cat tsconfig.json

# Build while ignoring type errors (temporary workaround)
npx tsc --noEmit false
```

### Cesium fails to load

```html
<!-- Check the Cesium Ion token -->
<script>
Cesium.Ion.defaultAccessToken = 'YOUR_ACTUAL_TOKEN';
</script>
```

### CORS errors

```bash
# Use a CORS-enabled server when serving local files
npx http-server . -p 8080 --cors
```

### Web Worker errors

Without a `workerUrl`, decoding happens on the main thread, so
Worker-related errors can't occur. When you do pass `workerUrl`, make
sure the path actually resolves:

```javascript
// Assumes a bundler that supports the new URL(..., import.meta.url)
// pattern, like Vite
const workerUrl = new URL(
  '../src/workers/laz-decoder.worker.ts',
  import.meta.url
);
```

---

## Performance Tuning

### Memory Settings

`maximumMemoryUsage` is the budget (in MB) for the LRU cache that holds
decoded data for nodes that have scrolled out of view. Nodes currently
visible on screen are never evicted regardless of this budget.

### Adjusting LOD Quality

```javascript
// Lower quality, faster loading
maximumScreenSpaceError: 32

// Default quality
maximumScreenSpaceError: 16

// Higher quality, slower loading
maximumScreenSpaceError: 4
```

### Adjusting Point Size

```javascript
// Dense point clouds
pointSize: 1

// Medium
pointSize: 2

// Sparse point clouds
pointSize: 4
```

---

## Development Workflow

### 1. Feature Development

```bash
# Create a feature branch
git checkout -b feature/new-feature

# Start the dev server
npm run dev

# Edit code
# Modify files under src/

# See changes live
# Browser auto-reloads
```

### 2. Testing

```bash
# Unit tests
npm test

# Browser testing
npm run build
npx http-server . -p 8080
```

### 3. Committing

```bash
git add .
git commit -m "feat: add new feature"
git push origin feature/new-feature
```

---

## Publishing

### Publishing as an npm Package

```bash
# 1. Bump the version
npm version patch  # 0.1.0 -> 0.1.1
# or
npm version minor  # 0.1.0 -> 0.2.0

# 2. Build
npm run build

# 3. Publish to npm
npm publish

# 4. Push the tag
git push --tags
```

### Using It Directly

```bash
# Copy the build output
cp -r dist /path/to/your/project/node_modules/copc-cesium/
```

---

## Directory Structure

```
copc-cesium/
├── src/               # Source code
│   ├── index.ts
│   ├── types.ts
│   ├── COPCPointCloudProvider.ts
│   ├── core/          # COPC parsing
│   ├── render/        # Rendering
│   ├── network/       # HTTP
│   ├── culling/       # LOD/frustum culling
│   ├── cache/         # Caching
│   ├── transform/     # Coordinate transforms
│   └── workers/       # Worker pool + laz-decoder.worker.ts
├── demo/              # Demo pages
├── examples/          # Examples
├── dist/              # Build output (generated)
├── package.json
├── tsconfig.json
├── vite.config.ts
└── rollup.config.js
```

---

## Further Reading

- [API Documentation](./API.md)
- [CesiumJS Documentation](https://cesium.com/docs/)
- [COPC Specification](https://copc.io/)

---

## License

MIT License - free to use, modify, and distribute
