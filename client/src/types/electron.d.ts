export interface TypeArenaDesktopBridge {
  isElectron: boolean;
  saveCertificatePng: (
    dataUrl: string,
    defaultName: string,
  ) => Promise<{ saved: boolean; filePath?: string }>;
  getVersion: () => Promise<string>;
}

declare global {
  interface Window {
    typeArenaDesktop?: TypeArenaDesktopBridge;
  }
}
