const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

/**
 * Electron-builder afterPack hook.
 * Ad-hoc signs the macOS .app bundle so Apple Silicon / modern macOS
 * does not flag unsigned builds as "damaged and can't be opened".
 */
exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') {
    return;
  }

  const appName = `${context.packager.appInfo.productFilename}.app`;
  const appPath = path.join(context.appOutDir, appName);

  if (!fs.existsSync(appPath)) {
    throw new Error(`[afterPack] App bundle not found at ${appPath}`);
  }

  console.log(`[afterPack] Clearing extended attributes and ad-hoc signing: ${appPath}`);

  try {
    execFileSync('xattr', ['-cr', appPath], { stdio: 'inherit' });
  } catch (err) {
    console.warn(`[afterPack] xattr warning: ${err.message}`);
  }

  execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], {
    stdio: 'inherit',
  });
};
