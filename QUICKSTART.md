# COPC-Cesium Quick Start Guide

## 🚀 Get Started in 30 Seconds

```bash
# 1. Move into the project directory
cd copc-cesium

# 2. Run the quick-start script
./scripts/quick-start.sh

# 3. Start the dev server
npm run dev
```

The browser opens automatically and you can view the demo at http://localhost:5173/autzen.html.

---

## 📋 Summary of Ways to Run

### Option 1: Dev Mode (Recommended)

```bash
# Install dependencies
npm install

# Start the dev server
npm run dev
```

### Option 2: Build, Then Use

```bash
# Install dependencies
npm install

# Build the library
npm run build

# Test with an HTTP server
npx http-server . -p 8080
```

### Option 3: Automated Setup Script

```bash
# Run all the setup steps automatically
./scripts/quick-start.sh
```

---

## 🎯 Step-by-Step

### Step 1: Prerequisites

```bash
# Check Node.js version (18+ required)
node --version

# Check npm version
npm --version
```

### Step 2: Install Dependencies

```bash
npm install
```

Packages installed:
- ✅ cesium (the CesiumJS library, peerDependency)
- ✅ copc (COPC parsing)
- ✅ proj4 (coordinate transformation)
- ✅ typescript (compiler)
- ✅ vite (dev server)

### Step 3: Run

**Option A: Dev mode**
```bash
npm run dev
```
→ Opens http://localhost:5173/autzen.html automatically

**Option B: Production build**
```bash
npm run build
```
→ Generates build output in `dist/`

### Step 4: Test

```bash
# Open the example in your browser
# examples/basic.html
```

---

## 💡 Key Commands

| Command | Description | When to Use |
|--------|------|------|
| `npm install` | Install dependencies | Once, initially |
| `npm run dev` | Start the dev server | While developing |
| `npm run build` | Build the library | Before publishing |
| `npm test` | Run tests | To verify code |

---

## 📦 Usage Example

### Basic Usage

```javascript
import { COPCPointCloudProvider } from 'copc-cesium';
import { Viewer } from 'cesium';

// Create the Viewer
const viewer = new Viewer('cesiumContainer');

// Create a COPC provider
const provider = new COPCPointCloudProvider({
  url: 'https://example.com/data.copc.laz',
  colorMode: 'rgb'
});

// Initialize and load
await provider.initialize();
await provider.loadRootNode();

// Add to the scene (pass getPrimitive()'s return value, not the provider itself)
viewer.scene.primitives.add(provider.getPrimitive());

// Camera-based LOD/culling isn't automatic - drive it yourself every frame
viewer.scene.postRender.addEventListener(() => {
  provider.update(viewer.scene.frameState);
});
```

### Using It Directly from an HTML File

```html
<!DOCTYPE html>
<html>
<head>
    <script src="https://cesium.com/downloads/cesiumjs/releases/1.115/Build/Cesium/Cesium.js"></script>
</head>
<body>
    <div id="cesiumContainer"></div>
    <script type="module">
        import { COPCPointCloudProvider } from './dist/index.esm.js';

        const viewer = new Cesium.Viewer('cesiumContainer');
        const provider = new COPCPointCloudProvider({
            url: 'data.copc.laz'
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

## 🔍 Troubleshooting

### "npm: command not found"

```bash
# Node.js needs to be installed
# Ubuntu/Debian:
curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
sudo apt-get install -y nodejs

# macOS:
brew install node
```

### "Cannot find module 'cesium'"

```bash
# Reinstall dependencies
rm -rf node_modules package-lock.json
npm install
```

### Port 5173 is already in use

```bash
# Run on a different port
npm run dev -- --port 5174
```

### CORS errors

```bash
# Use a CORS-enabled server
npx http-server . -p 8080 --cors
```

---

## 📚 Further Reading

- **[SETUP.md](./SETUP.md)** - Detailed installation and setup guide
- **[API.md](./API.md)** - API reference
- **[README.md](./README.md)** - Project overview

---

## ⚡ Performance Tips

### Memory Settings

`maximumMemoryUsage` is the budget (in MB) for the LRU cache that holds
decoded data for nodes that have scrolled out of view. Nodes currently
visible on screen are never evicted regardless of this budget, so a
wide view with many simultaneously-visible nodes can still use more
memory than this value.

### Web Worker Decoding

Decoding runs on the main thread by default. Pass `workerUrl` to run
LAZ decoding on a separate thread instead:

```javascript
new COPCPointCloudProvider({
  url: 'data.copc.laz',
  workerUrl: new URL('../src/workers/laz-decoder.worker.ts', import.meta.url),
  workerPoolSize: 4
});
```

### LOD Quality

```javascript
// Faster loading
maximumScreenSpaceError: 32

// Balanced (default)
maximumScreenSpaceError: 16

// Higher quality
maximumScreenSpaceError: 4
```

---

## 🎨 Styling Options

```javascript
// RGB color
colorMode: 'rgb'

// Elevation-based
colorMode: 'elevation'

// Intensity-based
colorMode: 'intensity'

// Classification-based
colorMode: 'classification'
```

---

## 📞 Getting Help

If you have questions or run into issues:

1. **Check the docs**: README.md, SETUP.md, API.md
2. **Look at the examples**: examples/basic.html

---

**Happy Coding! 🎉**
