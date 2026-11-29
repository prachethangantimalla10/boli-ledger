const fs = require('fs');
const path = require('path');

const appJs = fs.readFileSync(path.join(__dirname, 'src', 'public', 'app.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(__dirname, 'src', 'public', 'index.html'), 'utf8');

const buttonMatches = Array.from(indexHtml.matchAll(/<button[^>]*id=['"]([^'"]+)['"][^>]*>/g), m => m[1]);
console.log('Button IDs in index.html:', buttonMatches.length);

const forms = Array.from(indexHtml.matchAll(/<form[^>]*id=['"]([^'"]+)['"][^>]*>/g), m => m[1]);
console.log('Forms in index.html:', forms);

const unhandledButtons = buttonMatches.filter(id => !appJs.includes(id));
console.log('Unhandled button IDs:', unhandledButtons);

const dataJumps = Array.from(indexHtml.matchAll(/data-jump=['"]([^'"]+)['"]/g), m => m[1]);
console.log('data-jump targets:', [...new Set(dataJumps)]);

const navButtons = Array.from(indexHtml.matchAll(/data-tab=['"]([^'"]+)['"]/g), m => m[1]);
console.log('data-tab targets:', [...new Set(navButtons)]);
