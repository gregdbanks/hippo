export type HippoMood = 'idle' | 'chomping' | 'queasy' | 'content' | 'happy';

export function HungryHippo({ mood }: { mood: HippoMood }) {
  return (
    <svg className={`sim-hippo sim-hippo-${mood}`} viewBox="0 0 220 150" role="img" aria-label={`A ${mood} hippo`}>
      <ellipse className="sim-skin-dark" cx="50" cy="30" rx="8" ry="11" />
      <ellipse className="sim-ear-in" cx="50" cy="32" rx="3.5" ry="6" />
      <ellipse className="sim-skin-dark" cx="70" cy="24" rx="8" ry="11" />
      <ellipse className="sim-ear-in" cx="70" cy="26" rx="3.5" ry="6" />
      <ellipse className="sim-mouth-in" cx="152" cy="104" rx="46" ry="12" />
      <ellipse className="sim-skin" cx="74" cy="78" rx="60" ry="50" />
      <ellipse className="sim-skin" cx="146" cy="72" rx="60" ry="36" />
      <rect className="sim-tooth" x="166" y="98" width="8" height="11" rx="2" />
      <rect className="sim-tooth" x="186" y="96" width="8" height="11" rx="2" />
      <ellipse className="sim-nostril" cx="176" cy="48" rx="5.5" ry="3.5" />
      <ellipse className="sim-nostril" cx="194" cy="55" rx="5" ry="3.2" />
      <ellipse className="sim-cheek" cx="114" cy="88" rx="11" ry="6" />
      <g className="sim-eye-open">
        <circle className="sim-eye-white" cx="88" cy="44" r="10" />
        <circle className="sim-pupil" cx="91" cy="45" r="5" />
        <circle className="sim-glint" cx="93" cy="42.5" r="1.6" />
      </g>
      <path className="sim-eye-shut" d="M79 46 q9 -8 18 0" />
      <path className="sim-brow" d="M77 29 l20 6" />
      <path className="sim-sweat" d="M128 22 q-5 9 0 12 q5 -3 0 -12 z" />
      <g className="sim-jaw">
        <rect className="sim-skin-dark" x="100" y="100" width="102" height="30" rx="15" />
        <rect className="sim-tooth" x="170" y="94" width="7" height="9" rx="1.5" />
        <rect className="sim-tooth" x="189" y="94" width="7" height="9" rx="1.5" />
      </g>
    </svg>
  );
}
