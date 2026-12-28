// signAndEditExecutable is off, so electron-builder leaves Electron's own icon and name in
// TypeArena.exe. This puts ours in, using the resedit package electron-builder ships with.
const fs = require('node:fs');
const path = require('node:path');
const { NtExecutable, NtExecutableResource, Resource, Data } = require('resedit');

exports.default = async function setExeIcon(context) {
  if (context.electronPlatformName !== 'win32') return;
  const { productFilename, productName } = context.packager.appInfo;
  const exePath = path.join(context.appOutDir, `${productFilename}.exe`);
  const exe = NtExecutable.from(fs.readFileSync(exePath));
  const resources = NtExecutableResource.from(exe);

  const icons = Data.IconFile.from(fs.readFileSync(path.join(__dirname, 'icon.ico'))).icons;
  for (const group of Resource.IconGroupEntry.fromEntries(resources.entries)) {
    Resource.IconGroupEntry.replaceIconsForResource(
      resources.entries,
      group.id,
      group.lang,
      icons.map((i) => i.data),
    );
  }

  const [version] = Resource.VersionInfo.fromEntries(resources.entries);
  for (const lang of version.getAllLanguagesForStringValues()) {
    version.setStringValues(lang, { FileDescription: productName, ProductName: productName });
  }
  version.outputToResourceEntries(resources.entries);

  resources.outputResource(exe);
  fs.writeFileSync(exePath, Buffer.from(exe.generate()));
};
