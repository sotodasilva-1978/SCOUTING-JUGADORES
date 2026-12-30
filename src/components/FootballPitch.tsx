export function FootballPitch() {
  return (
    <svg viewBox="0 0 680 1000" className="absolute inset-0 h-full w-full" aria-hidden="true"
      style={{ background: 'linear-gradient(to bottom, #0b4a3c 0%, #052b26 100%)' }}>
      {[0, 136, 272, 408, 544].map(x => <rect key={x} width="68" height="1000" x={x} fill="#ffffff" fillOpacity="0.025" />)}
      <g fill="none" stroke="#d9fff2" strokeOpacity="0.42" strokeWidth="4">
        <rect x="38" y="38" width="604" height="924" rx="10" />
        <path d="M38 500h604" />
        <circle cx="340" cy="500" r="92" />
        <circle cx="340" cy="500" r="5" fill="#d9fff2" />
        <path d="M205 38v150h270V38M265 38v62h150V38" />
        <path d="M205 962V812h270v150M265 962v-62h150v62" />
        <path d="M279 188a76 76 0 0 0 122 0M279 812a76 76 0 0 1 122 0" />
        <circle cx="340" cy="130" r="5" fill="#d9fff2" />
        <circle cx="340" cy="870" r="5" fill="#d9fff2" />
        <path d="M285 38V22h110v16M285 962v16h110v-16" />
      </g>
    </svg>
  );
}
