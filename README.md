{
  "name": "researchflow-collaboration",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "start": "node server.js",
    "dev": "node --watch server.js",
    "check": "node --check server.js && node --check public/app.js && node --check project-items.js",
    "postinstall": "node -e \"const fs=require('node:fs');const root='public/vendor/';fs.mkdirSync(root,{recursive:true});fs.cpSync('node_modules/katex/dist',root+'katex',{recursive:true});fs.copyFileSync('node_modules/@highlightjs/cdn-assets/highlight.min.js',root+'highlight.min.js');fs.copyFileSync('node_modules/@highlightjs/cdn-assets/styles/github.min.css',root+'highlight.css');fs.copyFileSync('node_modules/jszip/dist/jszip.min.js',root+'jszip.min.js')\""
  },
  "engines": {
    "node": ">=20"
  },
  "dependencies": {
    "bcryptjs": "^2.4.3",
    "connect-pg-simple": "^10.0.0",
    "dotenv": "^16.4.5",
    "express": "^4.21.2",
    "express-rate-limit": "^7.5.0",
    "express-session": "^1.18.1",
    "helmet": "^8.0.0",
    "mammoth": "^1.10.0",
    "multer": "^2.0.2",
    "pdf-parse": "^1.1.1",
    "pg": "^8.13.3",
    "katex": "0.19.1",
    "@highlightjs/cdn-assets": "11.12.0",
    "jszip": "^3.10.1"
  }
}
