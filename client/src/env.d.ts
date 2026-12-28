interface ImportMetaEnv {
  /** Address of the race server when the website is hosted apart from it */
  readonly VITE_SERVER_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
