// Color stays behind the controls, so the same glass can pick up different hues.
export function Wallpaper() {
  return (
    <svg
      className="wallpaper"
      aria-hidden="true"
      viewBox="0 0 1200 820"
      preserveAspectRatio="xMidYMid slice"
      fill="none"
    >
      <defs>
        <linearGradient id="sky" x1=".04" y1=".04" x2="1" y2=".8">
          <stop stopColor="light-dark(#7ed6ff,#184686)" />
          <stop offset=".29" stopColor="light-dark(#cddfff,#0d203b)" />
          <stop offset=".58" stopColor="light-dark(#d6cfff,#1b1246)" />
          <stop offset="1" stopColor="light-dark(#f7d8ed,#581b6b)" />
        </linearGradient>
        <linearGradient id="tide" x1=".15" y1=".32" x2=".8" y2=".9">
          <stop stopColor="light-dark(#e5fbff,#1b3e78)" />
          <stop offset=".22" stopColor="light-dark(#98ecfc,#0b648a)" />
          <stop offset=".55" stopColor="light-dark(#6eb4ff,#1553a7)" />
          <stop offset=".88" stopColor="light-dark(#887fff,#5230c4)" />
          <stop offset="1" stopColor="light-dark(#bb9eff,#702599)" />
        </linearGradient>
        <linearGradient id="light" x1=".35" y1="0" x2=".72" y2="1">
          <stop stopColor="#fff" stopOpacity=".93" />
          <stop offset=".23" stopColor="#e7faff" stopOpacity=".22" />
          <stop offset=".57" stopColor="#aeedff" stopOpacity=".65" />
          <stop offset="1" stopColor="#93b3ff" stopOpacity=".12" />
        </linearGradient>
        <linearGradient id="foam" x1=".34" y1="0" x2=".6" y2="1">
          <stop stopColor="#d7fbff" stopOpacity=".1" />
          <stop offset=".53" stopColor="#ffeaf9" stopOpacity=".8" />
          <stop offset="1" stopColor="#ffeaf9" stopOpacity=".12" />
        </linearGradient>
        <filter id="mist" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="38" />
        </filter>
      </defs>
      <path fill="url(#sky)" d="M0 0H1200V820H0Z" />
      <g filter="url(#mist)">
        <ellipse cx="1000" cy="105" rx="290" ry="240" fill="light-dark(#fbe1ed,#692f77)" />
        <ellipse cx="450" cy="83" rx="195" ry="200" fill="light-dark(#e5f8ff,#0b1830)" />
      </g>
      <path d="M-20 326C196 580 437 560 620 419S874 -18 1240 -53V930H-20Z" fill="url(#tide)" />
      <path
        d="M-45 180C192 474 364 568 644 441S947 36 1280 66V920H-45Z"
        fill="url(#light)"
        stroke="#ffffff91"
      />
      <path
        d="M-45 146C180 456 367 604 710 434S968 48 1290 78"
        stroke="#fff"
        strokeWidth="40"
        opacity=".64"
        filter="url(#mist)"
      />
      <path
        d="M-20 885C324 512 392 898 864 442C1034 278 1106 219 1250 245V880Z"
        fill="url(#foam)"
        stroke="#f5faff9c"
      />
      <path d="M-60 952C124 565 584 788 895 518S1232 298 1290 310V920Z" fill="url(#light)" stroke="#fff8" />
      <path d="M-45 815C407 532 617 957 945 660S1174 399 1260 390V930H-45Z" fill="url(#light)" />
    </svg>
  )
}
