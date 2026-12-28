import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { CertificateSheet, type CertificateData } from './CertificateSheet';

interface ResultCertificateModalProps extends CertificateData {
  open: boolean;
  onClose: () => void;
}

export const ResultCertificateModal: React.FC<ResultCertificateModalProps> = ({
  open,
  onClose,
  ...certificate
}) => {
  useEffect(() => {
    if (!open) return;
    // Capture, so Escape closes the dialog without also starting a new test
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Typing certificate"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="between">
          <h2 className="section-title">Your certificate</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X />
          </button>
        </div>
        <CertificateSheet {...certificate} />
      </div>
    </div>
  );
};
