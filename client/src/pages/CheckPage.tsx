import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BadgeCheck } from 'lucide-react';
import type { CertificateRecord } from '@typearena/shared';
import { api, ApiError } from '../lib/api';
import { testName } from '../lib/testName';
import { useShareBase, verifyUrl } from '../lib/verifyUrl';
import { CertificateArt } from '../components/typing/CertificateArt';

type Outcome =
  | { state: 'found'; certificate: CertificateRecord }
  | { state: 'missing' }
  | { state: 'failed' };

export const CheckPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const code = searchParams.get('code') ?? '';
  const [draft, setDraft] = useState(code);
  const [attempt, setAttempt] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  useEffect(() => {
    setDraft(code);
    setOutcome(null);
    if (!code) return;
    let stale = false;
    api
      .checkCertificate(code)
      .then(({ certificate }) => {
        if (!stale) setOutcome({ state: 'found', certificate });
      })
      .catch((err) => {
        if (stale) return;
        setOutcome({ state: err instanceof ApiError && err.status === 404 ? 'missing' : 'failed' });
      });
    return () => {
      stale = true;
    };
  }, [code, attempt]);

  const [shareBase] = useShareBase();
  const cert = outcome?.state === 'found' ? outcome.certificate : null;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Check a certificate</h1>
          <p className="page-sub">Scan the QR code on a certificate, or type its ID here</p>
        </div>
      </div>

      <div className="stack certificate">
        <form
          className="stack tight"
          onSubmit={(e) => {
            e.preventDefault();
            setSearchParams({ code: draft.trim() });
            setAttempt((n) => n + 1);
          }}
        >
          <label htmlFor="check-code" className="soft">
            Certificate ID, at the bottom left of the certificate
          </label>
          <div className="row nowrap">
            <input
              id="check-code"
              className="input num"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="TA-XXXX-XXXX"
              maxLength={20}
              autoComplete="off"
              spellCheck={false}
            />
            <button type="submit" className="btn btn-primary" disabled={!draft.trim()}>
              Check
            </button>
          </div>
        </form>

        <div role="status">
          {code && !outcome && <p className="soft">Checking</p>}
          {outcome?.state === 'missing' && (
            <div className="notice bad">
              No certificate has the ID {code}. Check it for typing mistakes. If it matches what is
              printed, TypeArena did not issue this certificate.
            </div>
          )}
          {outcome?.state === 'failed' && (
            <div className="notice bad">The server could not be reached, so this certificate was not checked</div>
          )}
          {cert && (
            <section className="stack" aria-label="Recorded certificate">
              <div className="notice good">
                <span>
                  <BadgeCheck aria-hidden="true" /> Genuine: TypeArena issued this certificate to{' '}
                  <b>{cert.name}</b>
                </span>
              </div>
              <CertificateArt
                name={cert.name}
                wpm={cert.wpm}
                rawWpm={cert.rawWpm}
                accuracy={cert.accuracy}
                durationMs={cert.durationMs}
                testedAt={cert.testedAt}
                code={cert.code}
                verifyUrl={verifyUrl(shareBase, cert.code)}
              />
              <div className="figures">
                {[
                  { label: 'Words per minute', value: Math.round(cert.wpm) },
                  { label: 'Accuracy', value: `${cert.accuracy.toFixed(1)}%` },
                  { label: 'Raw wpm', value: Math.round(cert.rawWpm) },
                  { label: 'Consistency', value: `${Math.round(cert.consistency)}%` },
                  {
                    label: 'Test',
                    value: cert.mode === 'custom' ? 'Text they chose' : testName(cert.mode, cert.subMode),
                  },
                ].map((f) => (
                  <div key={f.label} className="figure">
                    <span>{f.label}</span>
                    <b>{f.value}</b>
                  </div>
                ))}
              </div>
              <p className="soft">
                This is the original from TypeArena&apos;s records. If the certificate you were given has a
                different name or number, it was changed.
              </p>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
