import { copy } from "./content";

type Translate = (value: readonly [string, string]) => string;

export default function CoverageMap({ t }: { t: Translate }) {
  return <figure className="mp-map">
    <svg viewBox="0 0 440 330" role="img" aria-label={t(copy.coverageSample)}>
      <defs>
        <pattern id="mp-map-grid" width="22" height="22" patternUnits="userSpaceOnUse"><path d="M22 0H0V22" fill="none" stroke="#79508c" opacity=".38" /></pattern>
        <radialGradient id="mp-map-fill"><stop stopColor="#692c83" /><stop offset="1" stopColor="#1c0b33" /></radialGradient>
        <filter id="mp-map-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3" result="blur" /><feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
      </defs>
      <rect width="440" height="330" fill="url(#mp-map-fill)" />
      <rect width="440" height="330" fill="url(#mp-map-grid)" />
      <path d="M64 130l18-17 17-3 11-30 23 3 16-24 23 8 29-17 22 13 26-30 14 19 26 10 4 19 26 8 17-2 4 22 30 24-13 25 17 19-16 24 14 17-22 13-8 29-31-3-19 20-19-3-32 31-25-19-17 5-19-21-23 7-27-21-16 9-17-22-28 3-6-23-21-11 9-20-20-15 22-21z" fill="#8337ae" fillOpacity=".15" stroke="#ec85ff" strokeWidth="2" filter="url(#mp-map-glow)" />
      <circle cx="220" cy="169" r="93" fill="#ec9326" fillOpacity=".14" stroke="#ffc65a" strokeWidth="2" strokeDasharray="3 4" filter="url(#mp-map-glow)" />
      {[[121,108],[288,87],[315,162],[131,217],[293,248],[190,269]].map(([x,y]) =>
        <g key={x} transform={`translate(${x} ${y})`} fill="#df85ff"><path d="M0 13S-8 4-8-1a8 8 0 0 1 16 0c0 5-8 14-8 14z" /><circle cy="-1" r="3" fill="#3d1359" /></g>
      )}
      <g transform="translate(220 145)" fill="#ffd563" filter="url(#mp-map-glow)"><path d="M0 21S-13 5-13-2a13 13 0 0 1 26 0C13 5 0 21 0 21z" /><circle cy="-2" r="5" fill="#4c1c44" /></g>
      <path d="M145 214h150m-150 0 8-5m-8 5 8 5m142-5-8-5m8 5-8 5" stroke="#ffcf66" strokeWidth="2" />
      <rect x="183" y="201" width="74" height="26" rx="10" fill="#492446" />
      <text x="220" y="220" textAnchor="middle" fill="#fff0bc" fontSize="16" fontWeight="700">{t(copy.distance)}</text>
    </svg>
    <figcaption>{t(copy.coverageSample)} · {t(copy.noLocation)}</figcaption>
  </figure>;
}
