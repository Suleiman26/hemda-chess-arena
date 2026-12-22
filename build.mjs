import { build } from 'esbuild';
await build({ entryPoints: ['src/app.js'], bundle: true, format: 'iife', target: ['es2020'], minify: true, outfile: 'assets/app.js', logLevel: 'warning' });
console.log('built assets/app.js');
