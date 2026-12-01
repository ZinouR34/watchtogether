// Creates Windows shortcuts that start the WatchTogether desktop app:
//   - Desktop\WatchTogether.lnk
//   - Start menu\Programs\WatchTogether.lnk (Windows search, taskbar pinning, notifications)
//
// Run with Electron itself: `npm run shortcut` (from desktop/) or `npm run desktop:shortcut`.
//
// The shortcuts launch the signed electron.exe from node_modules with this folder as the
// app, which is what `npm run desktop` does. A locally built, unsigned WatchTogether.exe
// would be blocked on PCs with Smart App Control enforced (see docs/DESKTOP.md).
// The app runs the compiled code in dist/, so re-run `npm run build` (or this script)
// after changing the desktop sources.
"use strict";

const { app, nativeImage, shell } = require("electron");
const { existsSync, mkdirSync, writeFileSync } = require("node:fs");
const { join, resolve } = require("node:path");

const APP_DIR = resolve(__dirname, "..");
const PNG_ICON = join(APP_DIR, "static", "icon.png");
const ICO_ICON = join(APP_DIR, "static", "icon.ico");
const MAIN_SCRIPT = join(APP_DIR, "dist", "main", "main.js");
// Must match app.setAppUserModelId() in src/main/main.ts so the running window groups
// under the shortcut on the taskbar (same icon, pinning re-launches the shortcut).
const APP_USER_MODEL_ID = "app.watchtogether.desktop";
const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256];

/**
 * 32-bit DIB icon entry (BITMAPINFOHEADER + bottom-up BGRA rows + 1-bit AND mask): the
 * classic format every Windows component reads. nativeImage bitmaps are BGRA on Windows
 * and usually premultiplied, while icons need straight alpha.
 */
function dibEntry(image, size) {
  const pixels = image.toBitmap();
  let premultiplied = true;
  for (let i = 0; i < pixels.length && premultiplied; i += 4) {
    if (Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) > pixels[i + 3]) premultiplied = false;
  }

  const maskStride = Math.ceil(size / 32) * 4;
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0); // header size
  header.writeInt32LE(size, 4); // width
  header.writeInt32LE(size * 2, 8); // height: colour rows + mask rows
  header.writeUInt16LE(1, 12); // planes
  header.writeUInt16LE(32, 14); // bits per pixel
  header.writeUInt32LE(size * size * 4 + maskStride * size, 20); // image size

  const colour = Buffer.alloc(size * size * 4);
  const mask = Buffer.alloc(maskStride * size);
  for (let y = 0; y < size; y++) {
    const dstRow = size - 1 - y; // DIBs are stored bottom-up
    for (let x = 0; x < size; x++) {
      const src = (y * size + x) * 4;
      const dst = (dstRow * size + x) * 4;
      const alpha = pixels[src + 3];
      for (let c = 0; c < 3; c++) {
        const value = pixels[src + c];
        colour[dst + c] = premultiplied && alpha > 0 ? Math.min(255, Math.round((value * 255) / alpha)) : value;
      }
      colour[dst + 3] = alpha;
      if (alpha === 0) mask[dstRow * maskStride + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return Buffer.concat([header, colour, mask]);
}

/** Builds a multi-size .ico from the app's PNG logo (DIB entries, PNG-compressed at 256 px as usual). */
function buildIco(pngPath) {
  const source = nativeImage.createFromPath(pngPath);
  if (source.isEmpty()) throw new Error(`Could not read ${pngPath}`);

  const images = ICO_SIZES.map((size) => {
    const image = source.resize({ width: size, height: size, quality: "best" });
    return size >= 256 ? image.toPNG() : dibEntry(image, size);
  });
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(images.length, 4);

  let offset = header.length;
  images.forEach((png, i) => {
    const size = ICO_SIZES[i];
    const entry = 6 + 16 * i;
    header.writeUInt8(size >= 256 ? 0 : size, entry); // width (0 means 256)
    header.writeUInt8(size >= 256 ? 0 : size, entry + 1); // height
    header.writeUInt8(0, entry + 2); // palette size
    header.writeUInt8(0, entry + 3); // reserved
    header.writeUInt16LE(1, entry + 4); // colour planes
    header.writeUInt16LE(32, entry + 6); // bits per pixel
    header.writeUInt32LE(png.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...images]);
}

function main() {
  if (process.platform !== "win32") {
    console.log("Shortcuts are only created on Windows.");
    return;
  }
  if (!existsSync(MAIN_SCRIPT)) {
    throw new Error(`${MAIN_SCRIPT} is missing — run "npm run build" in desktop/ first.`);
  }

  writeFileSync(ICO_ICON, buildIco(PNG_ICON));

  const shortcut = {
    target: process.execPath, // node_modules/electron/dist/electron.exe
    args: `"${APP_DIR}"`,
    cwd: APP_DIR,
    description: "WatchTogether — friends, groups, voice and screen sharing",
    icon: ICO_ICON,
    iconIndex: 0,
    appUserModelId: APP_USER_MODEL_ID,
  };

  const startMenuDir = join(app.getPath("appData"), "Microsoft", "Windows", "Start Menu", "Programs");
  mkdirSync(startMenuDir, { recursive: true });
  const locations = [join(app.getPath("desktop"), "WatchTogether.lnk"), join(startMenuDir, "WatchTogether.lnk")];

  for (const location of locations) {
    // "create" overwrites an existing shortcut, so re-running the script repairs it.
    if (!shell.writeShortcutLink(location, "create", shortcut)) {
      throw new Error(`Could not write ${location}`);
    }
    console.log(`Shortcut ready: ${location}`);
  }
}

try {
  main();
  app.exit(0);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  app.exit(1);
}
