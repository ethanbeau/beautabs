import esbuild from 'esbuild';
import fs from 'fs';
import path from 'path';

const isWatch = process.argv.includes('--watch');

async function copyFile(src, dest) {
  await fs.promises.mkdir(path.dirname(dest), { recursive: true });
  await fs.promises.copyFile(src, dest);
  console.log(`Copied ${src} to ${dest}`);
}

async function build() {
  const buildOptions = [
    {
      entryPoints: ['src/background/worker.ts'],
      bundle: true,
      outfile: 'dist/background/worker.js',
      format: 'esm',
      sourcemap: true,
      minify: !isWatch,
      logLevel: 'info',
    },
    {
      entryPoints: ['src/options/options.ts'],
      bundle: true,
      outfile: 'dist/options/options.js',
      format: 'esm',
      sourcemap: true,
      minify: !isWatch,
      logLevel: 'info',
    },
    {
      entryPoints: ['src/sidepanel/sidepanel.ts'],
      bundle: true,
      outfile: 'dist/sidepanel/sidepanel.js',
      format: 'esm',
      sourcemap: true,
      minify: !isWatch,
      logLevel: 'info',
    },
    {
      entryPoints: ['src/newtab/newtab.ts'],
      bundle: true,
      outfile: 'dist/newtab/newtab.js',
      format: 'esm',
      sourcemap: true,
      minify: !isWatch,
      logLevel: 'info',
    }
  ];

  const copyAssets = async () => {
    await copyFile('src/manifest.json', 'dist/manifest.json');
    await copyFile('src/options/options.html', 'dist/options/options.html');
    await copyFile('src/options/options.css', 'dist/options/options.css');
    await copyFile('src/sidepanel/sidepanel.html', 'dist/sidepanel/sidepanel.html');
    await copyFile('src/sidepanel/sidepanel.css', 'dist/sidepanel/sidepanel.css');
    await copyFile('src/newtab/newtab.html', 'dist/newtab/newtab.html');
    await copyFile('src/newtab/newtab.css', 'dist/newtab/newtab.css');
    await copyFile('src/icons/icon.png', 'dist/icons/icon.png');
  };

  if (isWatch) {
    const contexts = await Promise.all(buildOptions.map(opt => esbuild.context(opt)));
    for (const ctx of contexts) {
      await ctx.watch();
    }
    await copyAssets();
    console.log('Watching files for changes...');
  } else {
    for (const opt of buildOptions) {
      await esbuild.build(opt);
    }
    await copyAssets();
    console.log('Build completed successfully.');
  }
}

build().catch((err) => {
  console.error(err);
  process.exit(1);
});
