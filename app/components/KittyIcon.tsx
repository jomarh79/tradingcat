// Gatita del logo de TraderCat: blanca con manchas naranjas en la frente y las orejas, ojos azul grisáceo, nariz rosa.
// Dibujo propio (SVG), sin dependencias. `size` es el ancho y el alto en píxeles.
export default function KittyIcon({ size = 24 }: { size?: number }) {
  const head = 'M13 50 C13 36 17 24 20 10 L45 27 C48 26.5 52 26.5 55 27 L80 10 C83 24 87 36 87 50 C87 76 71 92 50 92 C29 92 13 76 13 50 Z'
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" style={{ flexShrink: 0, display: 'block' }}>
      <defs>
        <clipPath id="kitty-head"><path d={head} /></clipPath>
      </defs>
      <path d={head} fill="#f6f0e6" />
      <g clipPath="url(#kitty-head)">
        <path d="M10 8 L46 8 C50 20 46 36 40 46 C34 50 24 44 17 36 C12 28 10 18 10 8 Z" fill="#eaa458" />
        <path d="M62 8 L92 8 C92 22 88 36 80 42 C72 44 64 38 61 28 C60 20 60 14 62 8 Z" fill="#f0b673" />
      </g>
      <path d="M24 17 L40 28 L22 37 Z" fill="#f2b9a8" opacity="0.85" />
      <path d="M76 17 L60 28 L78 37 Z" fill="#f2b9a8" opacity="0.85" />
      <ellipse cx="34" cy="55" rx="8" ry="8.6" fill="#8fb0c0" />
      <ellipse cx="66" cy="55" rx="8" ry="8.6" fill="#8fb86a" />
      <ellipse cx="34" cy="55.5" rx="4.2" ry="6" fill="#1b1b1f" />
      <ellipse cx="66" cy="55.5" rx="4.2" ry="6" fill="#1b1b1f" />
      <circle cx="36" cy="52.5" r="2" fill="#fff" />
      <circle cx="68" cy="52.5" r="2" fill="#fff" />
      <path d="M45.5 67 Q50 65 54.5 67 Q52.5 72 50 73 Q47.5 72 45.5 67 Z" fill="#e79a9a" />
      <path d="M50 73 L50 77 M50 77 Q46 81 42 78 M50 77 Q54 81 58 78" fill="none" stroke="#b78a82" strokeWidth="1.6" strokeLinecap="round" />
      <g stroke="#cfc6b8" strokeWidth="1.2" strokeLinecap="round">
        <path d="M30 70 L12 66" /><path d="M30 74 L12 76" />
        <path d="M70 70 L88 66" /><path d="M70 74 L88 76" />
      </g>
    </svg>
  )
}