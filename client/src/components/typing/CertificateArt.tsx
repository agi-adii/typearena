import React, { useMemo } from 'react';
import qrcode from 'qrcode-generator';
import { Gauge, Target } from 'lucide-react';
import { TA_PATH } from '../Logo';
import latin from '@fontsource-variable/montserrat/files/montserrat-latin-wght-normal.woff2?inline';
import latinExt from '@fontsource-variable/montserrat/files/montserrat-latin-ext-wght-normal.woff2?inline';

interface CertificateArtProps {
  ref?: React.Ref<SVGSVGElement>;
  name: string;
  wpm: number;
  accuracy: number;
  testedAt: string;
  /** Issued by the server; null while the test is not registered */
  code: string | null;
  verifyUrl: string | null;
}

export const CERTIFICATE_WIDTH = 1536;
export const CERTIFICATE_HEIGHT = 1024;

// Fonts travel inside the SVG, so the saved image looks the same on every computer
const STYLE = `
@font-face{font-family:'TA Certificate';font-weight:100 900;src:url(${latinExt}) format('woff2');unicode-range:U+0100-02BA,U+1E00-1E9F,U+1EF2-1EFF,U+2C60-2C7F}
@font-face{font-family:'TA Certificate';font-weight:100 900;src:url(${latin}) format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+2000-206F}
`;
const FONT = "'TA Certificate','Segoe UI','Noto Sans',sans-serif";

const INK = '#0d0c14';
const SOFT = '#3b3650';
const PURPLE = '#4a12b8';

const CARD_WIDTH = 340;
const CARD_GAP = 32;
const QR_SIZE = 164;

/** Largest size at which the name still fits its line. Scripts such as Chinese are wider. */
function nameSize(name: string): number {
  const ems = [...name].reduce((sum, ch) => sum + (ch.codePointAt(0)! > 0x2e80 ? 1.05 : 0.68), 0);
  return Math.min(80, 940 / Math.max(ems, 1));
}

function qrPath(text: string): { d: string; count: number } {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const count = qr.getModuleCount();
  let d = '';
  for (let y = 0; y < count; y++) {
    for (let x = 0; x < count; x++) {
      if (qr.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    }
  }
  return { d, count };
}

const Monogram: React.FC<{ transform: string; fill: string }> = ({ transform, fill }) => (
  <path
    transform={transform}
    fill={fill}
    d={TA_PATH}
  />
);

export const CertificateArt: React.FC<CertificateArtProps> = ({
  ref,
  name,
  wpm,
  accuracy,
  testedAt,
  code,
  verifyUrl,
}) => {
  const qr = useMemo(() => (verifyUrl ? qrPath(verifyUrl) : null), [verifyUrl]);
  const issued = new Date(testedAt).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  const cards = [
    { Icon: Gauge, value: `${Math.round(wpm)} WPM`, label: 'Typing Speed' },
    { Icon: Target, value: `${Number(accuracy.toFixed(1))}%`, label: 'Accuracy' },
  ];
  const cardsLeft = (CERTIFICATE_WIDTH + CARD_GAP - cards.length * (CARD_WIDTH + CARD_GAP)) / 2;

  return (
    <svg
      ref={ref}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${CERTIFICATE_WIDTH} ${CERTIFICATE_HEIGHT}`}
      fontFamily={FONT}
      fontWeight="500"
      textRendering="geometricPrecision"
      fill={INK}
      role="img"
      aria-label={`Typing certificate for ${name || 'you'}: ${Math.round(wpm)} words per minute, ${accuracy.toFixed(1)}% accuracy`}
      style={{ display: 'block', width: '100%', height: 'auto' }}
    >
      <style>{STYLE}</style>
      <defs>
        <linearGradient id="ta-purple" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7a3ff2" />
          <stop offset="1" stopColor="#4a12b8" />
        </linearGradient>
        <linearGradient id="ta-mark" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#5a1fd0" />
          <stop offset="1" stopColor="#23135c" />
        </linearGradient>
        <linearGradient id="ta-wave" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#dcdae6" stopOpacity="0.15" />
          <stop offset="0.6" stopColor="#dcd9ea" stopOpacity="0.6" />
          <stop offset="1" stopColor="#d9ccff" stopOpacity="0.55" />
        </linearGradient>
        <linearGradient id="ta-frame" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7a3ff2" />
          <stop offset="0.16" stopColor="#1b1530" />
          <stop offset="0.84" stopColor="#1b1530" />
          <stop offset="1" stopColor="#7a3ff2" />
        </linearGradient>
        <linearGradient id="ta-rule-left">
          <stop offset="0" stopColor={INK} stopOpacity="0" />
          <stop offset="0.5" stopColor={INK} />
        </linearGradient>
        <linearGradient id="ta-rule-right">
          <stop offset="0.5" stopColor={INK} />
          <stop offset="1" stopColor={INK} stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Paper and waves */}
      <rect width="1536" height="1024" fill="#fbfbfd" />
      <g fill="url(#ta-wave)">
        <path d="M790 300C980 250 1040 90 1220 60S1450 40 1536 0V150C1420 170 1330 330 1180 400S900 420 790 300Z" opacity="0.5" />
        <path d="M1060 440C1240 400 1330 250 1536 190V330C1400 330 1260 470 1060 440Z" opacity="0.6" />
        <path d="M0 745C160 720 250 800 380 870S640 980 800 1024H0Z" />
        <path d="M0 830C140 760 260 830 400 900S600 1000 700 1024H0Z" opacity="0.7" />
      </g>

      {/* Corners */}
      <g>
        <path d="M0 0H285L0 252Z" fill="#0b0a12" />
        <path d="M205 0H285L0 252V180Z" fill="#2b2838" />
        <path d="M180 0H240L95 128H35Z" fill="url(#ta-purple)" opacity="0.55" />
        <path d="M95 134H143L0 262V219Z" fill="url(#ta-purple)" />
        <path d="M262 0H266L0 236V232Z" fill="#ffffff" opacity="0.85" />
        <path d="M1536 826V1024H1277Z" fill="#0b0a12" />
        <path d="M1536 876V936L1420 1024H1342Z" fill="url(#ta-purple)" />
        <path d="M1536 868V873L1338 1024H1332Z" fill="#ffffff" opacity="0.85" />
      </g>
      <rect x="25" y="23" width="1489" height="973" rx="22" fill="none" stroke="url(#ta-frame)" strokeWidth="2" />

      {/* Header */}
      <Monogram transform="translate(232 84)" fill="url(#ta-mark)" />
      <path d="M369 78V147" stroke={INK} strokeWidth="2" />
      <text x="393" y="127" fontSize="46" fontWeight="700" letterSpacing="-0.5">
        Type<tspan fill={PURPLE}>Arena</tspan>
      </text>
      <text x="1438" y="122" fontSize="24" textAnchor="end" fill={SOFT} wordSpacing="8">
        Type • Test • Achieve
      </text>

      {/* Title */}
      <rect x="125" y="242" width="235" height="2" fill="url(#ta-rule-left)" />
      <rect x="1176" y="242" width="235" height="2" fill="url(#ta-rule-right)" />
      <text x="768" y="265" fontSize="100" fontWeight="800" textAnchor="middle">
        CERTIFICATE
      </text>
      <text x="774" y="312" fontSize="31" fontWeight="600" textAnchor="middle" letterSpacing="12">
        OF TYPING EXCELLENCE
      </text>

      {/* Name */}
      <text x="768" y="379" fontSize="30" textAnchor="middle" fill={SOFT}>
        This is to certify that
      </text>
      <text
        x="768"
        y="462"
        fontSize={nameSize(name)}
        fontWeight="700"
        textAnchor="middle"
        fill={name ? INK : '#a9a6b5'}
      >
        {name || 'Your Name'}
      </text>
      <rect x="285" y="484" width="966" height="3" fill={PURPLE} />
      <text x="768" y="537" fontSize="26" textAnchor="middle">
        has successfully completed a typing test on{' '}
        <tspan fontWeight="700" fill={PURPLE}>
          TypeArena
        </tspan>{' '}
        and achieved the following results:
      </text>

      {/* Results */}
      {cards.map(({ Icon, value, label }, i) => (
        <g key={label} transform={`translate(${cardsLeft + i * (CARD_WIDTH + CARD_GAP)} 568)`} textAnchor="middle">
          <rect width={CARD_WIDTH} height="152" rx="24" fill="#f7f6fc" stroke="#bdb9cc" strokeWidth="1.5" />
          <Icon x={CARD_WIDTH / 2 - 26} y={12} width={52} height={52} color={PURPLE} strokeWidth={1.75} />
          <text x={CARD_WIDTH / 2} y="102" fontSize="39" fontWeight="700">
            {value}
          </text>
          <text x={CARD_WIDTH / 2} y="133" fontSize="21" fill={SOFT}>
            {label}
          </text>
        </g>
      ))}

      <rect x="230" y="771" width="250" height="2" fill="url(#ta-rule-left)" />
      <rect x="1056" y="771" width="180" height="2" fill="url(#ta-rule-right)" />
      <text x="768" y="781" fontSize="27" fontStyle="italic" fontWeight="500" textAnchor="middle" letterSpacing="2.5">
        Keep typing. Keep improving!
      </text>

      {/* Certificate ID */}
      <text x="69" y="880" fontSize="22">
        Certificate ID:{' '}
        <tspan fontWeight="700" fill={code ? PURPLE : SOFT}>
          {code ?? 'Not registered'}
        </tspan>
      </text>
      <text x="69" y="913" fontSize="22">
        Issued on: {issued}
      </text>

      {/* Seal */}
      <rect x="543" y="876" width="142" height="2" fill={INK} opacity="0.7" />
      <rect x="851" y="876" width="142" height="2" fill={INK} opacity="0.7" />
      <path d="M738 905L710 944L736 942L750 959L772 915Z" fill="url(#ta-purple)" />
      <path d="M798 905L826 944L800 942L786 959L764 915Z" fill="url(#ta-purple)" />
      <g fill="#0f0d1a">
        {Array.from({ length: 18 }, (_, i) => {
          const angle = (i * Math.PI) / 9;
          return (
            <circle key={i} cx={768 + 47 * Math.cos(angle)} cy={876 + 47 * Math.sin(angle)} r="9.500" />
          );
        })}
        <circle cx="768" cy="876" r="50" />
      </g>
      <circle cx="768" cy="876" r="44" fill="none" stroke="#8a55f7" strokeWidth="3" />
      <Monogram transform="translate(741 862) scale(0.5)" fill="#ffffff" />

      {/* Signature */}
      <path
        transform="translate(1039 799) scale(0.24)"
        d="M645 123C540 150 440 178 340 208C250 236 150 262 85 288C62 297 58 314 86 316L258 316C284 316 288 296 284 268C278 226 260 160 238 124C224 102 210 100 198 122C174 166 146 232 124 296C110 336 96 376 100 400C104 420 122 422 150 418C230 404 420 320 676 218C694 211 708 204 730 203M392 184C366 184 342 204 346 220C350 234 376 222 392 200C410 174 420 132 418 114C416 102 406 104 405 122C403 156 406 184 420 212M416 178C424 196 440 206 462 203C484 200 498 186 500 166M460 91L460 92M550 72C540 74 538 92 539 116C540 146 550 164 547 180C543 194 526 192 525 178C524 162 548 150 580 138C612 126 642 108 660 88C664 116 672 142 682 164C690 158 696 152 700 146M700 97C702 140 700 190 690 228C682 256 668 276 656 275C644 272 656 236 678 206C704 172 756 134 796 100C812 86 824 68 814 61C802 56 786 76 790 90C796 104 818 94 838 86"
        fill="none"
        stroke={INK}
        strokeWidth="8.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M1044 905H1252" stroke="#8f8a9e" strokeWidth="1.5" />
      <text x="1149" y="934" fontSize="18" fontWeight="500" textAnchor="middle" letterSpacing="1.5">
        TypeArena Team
      </text>

      {/* QR code */}
      {qr && (
        <g>
          <rect x="1282" y="750" width="200" height="222" rx="14" fill="#ffffff" stroke="#d5d1e2" strokeWidth="1.5" />
          <path
            transform={`translate(${1382 - QR_SIZE / 2} 768) scale(${QR_SIZE / qr.count})`}
            d={qr.d}
            shapeRendering="crispEdges"
          />
          <text x="1382" y="958" fontSize="17" fontWeight="600" textAnchor="middle">
            Scan to verify
          </text>
        </g>
      )}
    </svg>
  );
};

/** Renders the certificate to a PNG at twice its drawn size, sharp enough to print on A4. */
export async function certificateToPng(svg: SVGSVGElement): Promise<string> {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  const width = CERTIFICATE_WIDTH * 2;
  const height = CERTIFICATE_HEIGHT * 2;
  copy.removeAttribute('style');
  copy.setAttribute('width', String(width));
  copy.setAttribute('height', String(height));

  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
  await image.decode();
  // Safari reports the image as ready before the fonts inside it are
  await new Promise((resolve) => setTimeout(resolve, 100));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')!.drawImage(image, 0, 0, width, height);
  return canvas.toDataURL('image/png');
}
