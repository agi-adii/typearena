import React, { useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { nameCertificate, useCertificateStore } from '../../store/useCertificateStore';
import { useShareBase, verifyUrl } from '../../lib/verifyUrl';
import { CertificateArt, certificateToPng } from './CertificateArt';
import { useSettingsStore } from '../../store/useSettingsStore';

export interface CertificateData {
  nickname: string;
  wpm: number;
  rawWpm: number;
  accuracy: number;
  durationMs: number;
  testedAt: string;
  /** Code stored with the local result, used to find the one the server issued */
  certificateCode: string;
}

/** The certificate itself, a field for the name printed on it, and the PNG download. */
export const CertificateSheet: React.FC<CertificateData> = ({
  nickname,
  wpm,
  rawWpm,
  accuracy,
  durationMs,
  testedAt,
  certificateCode,
}) => {
  const savedName = useSettingsStore((s) => s.certificateName);
  const setSavedName = useSettingsStore((s) => s.setCertificateName);
  const issuedCode = useCertificateStore((s) => s.entries[certificateCode]?.code);
  const [shareBase, refreshShareBase] = useShareBase();
  const sheetRef = useRef<SVGSVGElement>(null);
  const [name, setName] = useState(savedName || (/^Guest( Typist)?$/.test(nickname) ? '' : nickname));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const cleanName = name.replace(/\s+/g, ' ').trim();

  const handleDownload = async () => {
    if (!sheetRef.current || !cleanName) return;
    setSaving(true);
    setMessage(null);
    setSavedName(cleanName);

    let registered: boolean;
    try {
      registered = await nameCertificate(certificateCode, cleanName);
    } catch {
      setMessage('Your name could not be saved with the certificate code. Check your connection and try again');
      setSaving(false);
      return;
    }

    try {
      if (registered && !shareBase) await refreshShareBase();
      // Let the sheet show a code that arrived just now
      await new Promise((resolve) => setTimeout(resolve, 50));
      const note = registered
        ? 'Anyone can scan its QR code to check it'
        : 'It has no QR code because the server has no record of this test, so nobody can check it';
      const dataUrl = await certificateToPng(sheetRef.current);
      const safeName = cleanName.replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, '-');
      const filename = `TypeArena-Certificate-${safeName}-${Math.round(wpm)}WPM.png`;

      if (window.typeArenaDesktop?.isElectron) {
        const res = await window.typeArenaDesktop.saveCertificatePng(dataUrl, filename);
        if (res.saved) setMessage(`Saved to ${res.filePath}. ${note}`);
      } else {
        const link = document.createElement('a');
        link.download = filename;
        link.href = dataUrl;
        link.click();
        setMessage(`Downloaded. ${note}`);
      }
    } catch (err) {
      setMessage(`The image could not be made: ${(err as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="stack">
      <form
        className="stack tight"
        onSubmit={(e) => {
          e.preventDefault();
          handleDownload();
        }}
      >
        <label htmlFor="certificate-name" className="soft">
          Your name, as it should appear on the certificate
        </label>
        <div className="row nowrap">
          <input
            id="certificate-name"
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Full name"
            maxLength={40}
            autoComplete="name"
          />
          <button type="submit" className="btn btn-primary" disabled={saving || !cleanName}>
            <Download />
            {saving ? 'Preparing' : 'Download'}
          </button>
        </div>
        {message && (
          <p className="soft" role="status">
            {message}
          </p>
        )}
      </form>

      <CertificateArt
        ref={sheetRef}
        name={cleanName}
        wpm={wpm}
        rawWpm={rawWpm}
        accuracy={accuracy}
        durationMs={durationMs}
        testedAt={testedAt}
        code={issuedCode ?? null}
        verifyUrl={verifyUrl(shareBase, issuedCode)}
      />
    </div>
  );
};
