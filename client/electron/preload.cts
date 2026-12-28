import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('typeArenaDesktop', {
  isElectron: true,
  saveCertificatePng: (dataUrl: string, defaultName: string) =>
    ipcRenderer.invoke('certificate:savePng', { dataUrl, defaultName }),
  getVersion: () => ipcRenderer.invoke('app:version'),
});
