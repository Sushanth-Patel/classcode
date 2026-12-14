const SYMBOLS = [
  { text: '</>', top: '6%', left: '5%', rotate: -10, delay: '0s', duration: '18s' },
  { text: '{}', top: '9%', left: '49%', rotate: 8, delay: '4.5s', duration: '21s' },
  { text: '=>', top: '7%', left: '90%', rotate: -7, delay: '9s', duration: '19s' },
  { text: '()', top: '46%', left: '6%', rotate: 11, delay: '2s', duration: '20s' },
  { text: '[]', top: '48%', left: '51%', rotate: -9, delay: '6.5s', duration: '17s' },
  { text: '::', top: '45%', left: '91%', rotate: 9, delay: '11s', duration: '22s' },
  { text: '&&', top: '87%', left: '7%', rotate: -8, delay: '5s', duration: '19s' },
  { text: '!=', top: '89%', left: '48%', rotate: 10, delay: '13s', duration: '20s' },
  { text: '//', top: '86%', left: '89%', rotate: -11, delay: '7.5s', duration: '18s' },
];

export function CodeSymbolsBg() {
  return (
    <div className="bg-symbols" aria-hidden="true">
      {SYMBOLS.map((sym) => (
        <span
          key={sym.text}
          className="bg-symbol"
          style={{
            top: sym.top,
            left: sym.left,
            animationDelay: sym.delay,
            animationDuration: sym.duration,
            ['--sym-rot' as string]: `${sym.rotate}deg`,
          }}
        >
          {sym.text}
        </span>
      ))}
    </div>
  );
}
