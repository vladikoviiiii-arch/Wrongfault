#!/bin/sh
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Node.js not found. Install Node 18+ from https://nodejs.org"; exit 1; }
npm install || { echo "npm install failed. Check your connection."; exit 1; }
[ -x node_modules/electron/dist/electron ] || node node_modules/electron/install.js || ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ node node_modules/electron/install.js || exit 1
npx electron . --setup
