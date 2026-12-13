#!/usr/bin/env node
/**
 * Generate PWA icons from SVG
 * Run: node scripts/generate-icons.js
 * Requires: npm install -D sharp
 */

import sharp from 'sharp';
import { readFileSync, mkdirSync, existsSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');
const publicDir = join(rootDir, 'public');
const iconsDir = join(publicDir, 'icons');

// Ensure icons directory exists
if (!existsSync(iconsDir)) {
  mkdirSync(iconsDir, { recursive: true });
}

// Read the source SVG
const svgPath = join(publicDir, 'favicon.svg');
const svgBuffer = readFileSync(svgPath);
const svgText = readFileSync(svgPath, 'utf8');

// Icon sizes to generate
const sizes = [72, 96, 128, 144, 152, 192, 384, 512];

async function generateIcons() {
  console.log('Generating PWA icons from favicon.svg...\n');

  for (const size of sizes) {
    // Regular icon
    await sharp(svgBuffer)
      .resize(size, size)
      .png()
      .toFile(join(iconsDir, `icon-${size}x${size}.png`));
    console.log(`  Created icon-${size}x${size}.png`);
  }

  // Maskable icons (with padding for safe zone)
  // Maskable icons need the content in the center 80% (safe zone)
  for (const size of [192, 512]) {
    const padding = Math.floor(size * 0.1); // 10% padding on each side
    const innerSize = size - padding * 2;

    await sharp(svgBuffer)
      .resize(innerSize, innerSize)
      .extend({
        top: padding,
        bottom: padding,
        left: padding,
        right: padding,
        background: { r: 37, g: 211, b: 102, alpha: 1 }, // #25D366
      })
      .png()
      .toFile(join(iconsDir, `icon-maskable-${size}x${size}.png`));
    console.log(`  Created icon-maskable-${size}x${size}.png`);
  }

  // Badge icon (small notification badge)
  await sharp(svgBuffer)
    .resize(72, 72)
    .png()
    .toFile(join(iconsDir, 'badge-72x72.png'));
  console.log('  Created badge-72x72.png');

  // Apple touch icons
  for (const size of [180, 152, 120]) {
    await sharp(svgBuffer)
      .resize(size, size)
      .png()
      .toFile(join(iconsDir, `apple-touch-icon-${size}x${size}.png`));
    console.log(`  Created apple-touch-icon-${size}x${size}.png`);
  }

  // PWA Screenshots for richer install UI
  // Wide screenshot (desktop) - 1280x720
  const wideWidth = 1280;
  const wideHeight = 720;
  const wideIconSize = 200;

  await sharp({
    create: {
      width: wideWidth,
      height: wideHeight,
      channels: 4,
      background: { r: 37, g: 211, b: 102, alpha: 1 }, // #25D366
    },
  })
    .composite([
      {
        input: await sharp(svgBuffer).resize(wideIconSize, wideIconSize).png().toBuffer(),
        gravity: 'center',
      },
    ])
    .png()
    .toFile(join(iconsDir, 'screenshot-wide.png'));
  console.log('  Created screenshot-wide.png (1280x720)');

  // Narrow screenshot (mobile) - 540x720
  const narrowWidth = 540;
  const narrowHeight = 720;
  const narrowIconSize = 150;

  await sharp({
    create: {
      width: narrowWidth,
      height: narrowHeight,
      channels: 4,
      background: { r: 37, g: 211, b: 102, alpha: 1 }, // #25D366
    },
  })
    .composite([
      {
        input: await sharp(svgBuffer).resize(narrowIconSize, narrowIconSize).png().toBuffer(),
        gravity: 'center',
      },
    ])
    .png()
    .toFile(join(iconsDir, 'screenshot-mobile.png'));
  console.log('  Created screenshot-mobile.png (540x720)');

  // favicon.ico fallback is a data-URI text file matching existing pattern
  const dataUri = `data:image/svg+xml,${svgText.replace(/#/g, '%23')}`;
  writeFileSync(join(publicDir, 'favicon.ico'), dataUri);
  console.log('  Created favicon.ico');

  console.log('\nDone! Icons and screenshots generated in public/icons/');
}

generateIcons().catch(console.error);
