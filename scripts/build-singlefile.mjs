import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const tmpOutDir = path.resolve(rootDir, '.singlefile-tmp');
const generatedDir = path.resolve(rootDir, 'src', 'generated');
const outputTxtPath = path.resolve(generatedDir, 'AsBuilt-MEP-Offline.txt');
const versionFilePath = path.resolve(rootDir, 'src', 'lib', 'version.ts');

function readAppVersion() {
  const src = fs.readFileSync(versionFilePath, 'utf8');
  const m = src.match(/APP_VERSION\s*=\s*['"]([^'"]+)['"]/);
  return m ? m[1] : '1.01';
}

async function buildSingleFile() {
  const appVersion = readAppVersion();
  if (fs.existsSync(tmpOutDir)) {
    fs.rmSync(tmpOutDir, { recursive: true, force: true });
  }

  await build({
    root: rootDir,
    base: './',
    plugins: [
      {
        name: 'stub-offline-downloader-for-singlefile',
        enforce: 'pre',
        resolveId(source) {
          if (source.endsWith('downloadOfflineFile') || source.endsWith('downloadOfflineFile.ts')) {
            return '\0virtual:stub-offline-downloader';
          }
          return null;
        },
        load(id) {
          if (id === '\0virtual:stub-offline-downloader') {
            return 'export async function downloadStandaloneOfflineHtml() {}';
          }
          return null;
        },
      },
      react(),
      tailwindcss(),
    ],
    resolve: {
      alias: {
        '@': rootDir,
      },
    },
    define: {
      __IS_SINGLE_FILE_BUILD__: JSON.stringify(true),
    },
    build: {
      outDir: tmpOutDir,
      emptyOutDir: true,
      copyPublicDir: false,
      cssCodeSplit: false,
      assetsInlineLimit: 100_000_000,
      sourcemap: false,
      target: 'es2020',
      rollupOptions: {
        output: {
          format: 'iife',
          name: 'AsBuiltMepApp',
          inlineDynamicImports: true,
          entryFileNames: 'bundle.js',
          assetFileNames: 'bundle.[ext]',
        },
      },
    },
  });

  const assetsFiles = fs.readdirSync(tmpOutDir);
  const jsFile = assetsFiles.find((f) => f.endsWith('.js'));
  const cssFile = assetsFiles.find((f) => f.endsWith('.css'));

  if (!jsFile) {
    throw new Error('Could not find compiled JS bundle in .singlefile-tmp');
  }

  const jsCode = fs.readFileSync(path.join(tmpOutDir, jsFile), 'utf8');
  const cssCode = cssFile
    ? fs.readFileSync(path.join(tmpOutDir, cssFile), 'utf8')
    : '';

  // Safely escape any literal closing script/style tags inside the minified bundle
  const safeJs = jsCode.replace(/<\/script/gi, '<\\/script');
  const safeCss = cssCode.replace(/<\/style/gi, '<\\/style');

  const standaloneHtml = `<!doctype html>
<html lang="fa" dir="rtl">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
    <title>مستندساز چونساخت تاسیسات | As-Built MEP v${appVersion} (نسخه آفلاین)</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link
      href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@500;600;700&family=Vazirmatn:wght@400;500;600;700;800&display=swap"
      rel="stylesheet"
    />
    <style>${safeCss}</style>
  </head>
  <body class="bg-slate-50 text-slate-900 antialiased selection:bg-blue-100 selection:text-blue-900">
    <div id="root"></div>
    <script>${safeJs}</script>
  </body>
</html>
`;

  fs.mkdirSync(generatedDir, { recursive: true });
  fs.writeFileSync(outputTxtPath, standaloneHtml, 'utf8');
  fs.rmSync(tmpOutDir, { recursive: true, force: true });

  const stats = fs.statSync(outputTxtPath);
  const sizeMb = (stats.size / (1024 * 1024)).toFixed(2);
  console.log(
    `Generated standalone single-file bundle v${appVersion}: ${outputTxtPath} -> AsBuilt-MEP-Offline-v${appVersion}.html (${sizeMb} MB)`
  );
}

buildSingleFile().catch((err) => {
  console.error(err);
  process.exit(1);
});
