const SYMBOLS = [
  { text: '</>', top: '6%', left: '5%', rotate: -11, delay: '0s', duration: '15s' },
  { text: '{}', top: '12%', left: '26%', rotate: 9, delay: '4.5s', duration: '19s' },
  { text: '()', top: '9%', left: '53%', rotate: -7, delay: '9s', duration: '17s' },
  { text: '[]', top: '15%', left: '82%', rotate: 12, delay: '2s', duration: '21s' },
  { text: '()', top: '26%', left: '14%', rotate: 8, delay: '11s', duration: '18s' },
  { text: '</>', top: '31%', left: '41%', rotate: -10, delay: '6s', duration: '16s' },
  { text: '[]', top: '28%', left: '68%', rotate: 10, delay: '13s', duration: '20s' },
  { text: '{}', top: '35%', left: '91%', rotate: -9, delay: '3.5s', duration: '17s' },
  { text: '[]', top: '47%', left: '8%', rotate: -12, delay: '8s', duration: '22s' },
  { text: '()', top: '52%', left: '34%', rotate: 7, delay: '1.5s', duration: '16s' },
  { text: '{}', top: '49%', left: '61%', rotate: -8, delay: '10.5s', duration: '19s' },
  { text: '</>', top: '56%', left: '84%', rotate: 11, delay: '5.5s', duration: '18s' },
  { text: '{}', top: '68%', left: '17%', rotate: 10, delay: '12.5s', duration: '20s' },
  { text: '</>', top: '72%', left: '47%', rotate: -6, delay: '3s', duration: '15s' },
  { text: '()', top: '70%', left: '74%', rotate: 13, delay: '7.5s', duration: '21s' },
  { text: '[]', top: '79%', left: '93%', rotate: -11, delay: '14s', duration: '17s' },
  { text: '</>', top: '88%', left: '7%', rotate: 8, delay: '6.5s', duration: '19s' },
  { text: '[]', top: '91%', left: '31%', rotate: -9, delay: '1.2s', duration: '18s' },
  { text: '{}', top: '87%', left: '58%', rotate: 12, delay: '9.5s', duration: '16s' },
  { text: '()', top: '93%', left: '81%', rotate: -7, delay: '4s', duration: '22s' },
];

export function CodeSymbolsBg() {
  return (
    <div className="bg-symbols" aria-hidden="true">
      {SYMBOLS.map((sym, idx) => (
        <span
          key={idx}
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
