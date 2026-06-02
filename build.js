import { rolldown, watch } from 'rolldown';
import fs from 'fs';
import path from 'path';
import minifyHtml from '@minify-html/node';
import { transform } from 'lightningcss';

const isWatch = process.argv.includes('--watch');

async function processAsset(src, dest) {
  await fs.promises.mkdir(path.dirname(dest), { recursive: true });
  
  if (isWatch) {
    await fs.promises.copyFile(src, dest);
    return;
  }

  const ext = path.extname(src);
  if (ext === '.html') {
    const content = await fs.promises.readFile(src);
    const minified = minifyHtml.minify(content, {
      minify_css: true,
      minify_js: true,
    });
    await fs.promises.writeFile(dest, minified);
  } else if (ext === '.css') {
    const content = await fs.promises.readFile(src);
    const { code } = transform({
      filename: src,
      code: content,
      minify: true,
    });
    await fs.promises.writeFile(dest, code);
  } else {
    await fs.promises.copyFile(src, dest);
  }
}

async function build() {
  // Clean dist directory
  if (fs.existsSync('dist')) {
    await fs.promises.rm('dist', { recursive: true, force: true });
  }

  const inputOptions = {
    input: {
      'background/worker': 'src/background/worker.ts',
      'options/options': 'src/options/options.ts',
      'sidepanel/sidepanel': 'src/sidepanel/sidepanel.ts',
      'newtab/newtab': 'src/newtab/newtab.ts',
    },
  };

  const outputOptions = {
    dir: 'dist',
    format: 'esm',
    sourcemap: isWatch,
    minify: !isWatch,
  };

  const copyAssets = async () => {
    const assets = [
      ['src/manifest.json', 'dist/manifest.json'],
      ['src/options/options.html', 'dist/options/options.html'],
      ['src/options/options.css', 'dist/options/options.css'],
      ['src/sidepanel/sidepanel.html', 'dist/sidepanel/sidepanel.html'],
      ['src/sidepanel/sidepanel.css', 'dist/sidepanel/sidepanel.css'],
      ['src/newtab/newtab.html', 'dist/newtab/newtab.html'],
      ['src/newtab/newtab.css', 'dist/newtab/newtab.css'],
      ['src/icons/icon.png', 'dist/icons/icon.png'],
      ['src/icons/icon-48.png', 'dist/icons/icon-48.png'],
      ['src/icons/icon-32.png', 'dist/icons/icon-32.png'],
      ['src/icons/icon-16.png', 'dist/icons/icon-16.png'],
    ];
    await Promise.all(assets.map(([src, dest]) => processAsset(src, dest)));
    console.log('Assets processed.');
  };

  if (isWatch) {
    const watcher = await watch({
      ...inputOptions,
      output: outputOptions,
    });

    watcher.on('event', async (event) => {
      if (event.code === 'BUNDLE_END') {
        console.log(`Build completed in ${event.duration}ms`);
        await copyAssets();
      } else if (event.code === 'ERROR') {
        console.error('Build error:', event.error);
      }
    });

    console.log('Watching files for changes...');
  } else {
    const bundle = await rolldown(inputOptions);
    await bundle.write(outputOptions);
    await copyAssets();
    console.log('Build completed successfully.');
  }
}

build().catch((err) => {
  console.error(err);
  process.exit(1);
});
