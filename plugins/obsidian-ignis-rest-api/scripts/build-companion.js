'use strict';

// Copies the readable companion source to the loadable dist bundle (zero dependencies).
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const src = path.join(root, 'server-plugin', 'obsidian', 'src', 'companion.js');
const distDir = path.join(root, 'server-plugin', 'obsidian', 'dist');
const dist = path.join(distDir, 'obsidian-local-rest-api.js');

fs.mkdirSync(distDir, { recursive: true });
fs.copyFileSync(src, dist);
const bytes = fs.statSync(dist).size;
console.log(`companion dist written: ${path.relative(root, dist)} (${bytes} bytes)`);
