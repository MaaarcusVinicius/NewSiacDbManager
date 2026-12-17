const BIN_STRIPS = [
  { x: 197, height: 8, delay: "-0.05s" },
  { x: 202, height: 10, delay: "-0.32s" },
  { x: 207, height: 9, delay: "-0.16s" },
  { x: 212, height: 11, delay: "-0.44s" },
  { x: 217, height: 8, delay: "-0.24s" },
  { x: 222, height: 10, delay: "-0.52s" },
  { x: 227, height: 9, delay: "-0.1s" },
  { x: 232, height: 11, delay: "-0.38s" },
] as const;

const MOVABLE_DB_ROWS = [114, 142, 170] as const;

export function MovementCleanupAnimation() {
  return (
    <div className="flex flex-col items-center gap-2">
      <div
        aria-hidden="true"
        className="w-full max-w-[440px] rounded-[var(--radius-control)] border border-border/60 bg-muted/30 px-3 py-3"
        data-testid="movement-cleanup-animation"
      >
        <svg
          className="movement-cleanup-animation h-auto w-full"
          fill="none"
          role="presentation"
          viewBox="0 0 420 232"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <clipPath id="movement-cleanup-bin-clip">
              <path d="M191 188h44l-4 26h-36z" />
            </clipPath>
          </defs>

          <path
            d="M14 218V122C14 62 62 28 132 28c66 0 116 36 118 94v96Z"
            fill="var(--muted)"
            opacity="0.25"
          />
          <line
            opacity="0.7"
            stroke="var(--border)"
            strokeLinecap="round"
            strokeWidth="1.5"
            x1="12"
            x2="408"
            y1="218"
            y2="218"
          />

          <g opacity="0.9">
            <rect
              fill="var(--card)"
              height="32"
              rx="3"
              stroke="var(--border)"
              strokeWidth="1.4"
              width="44"
              x="24"
              y="46"
            />
            <path
              d="M29 70l10-12 8 8 6-6 9 10"
              opacity="0.65"
              stroke="var(--primary)"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="1.5"
            />
            <circle cx="56" cy="55" fill="var(--accent)" opacity="0.8" r="3" />
          </g>

          <g>
            <rect
              fill="var(--primary)"
              height="44"
              opacity="0.85"
              rx="6"
              width="13"
              x="25"
              y="126"
            />
            <rect
              fill="var(--primary)"
              height="8"
              opacity="0.9"
              rx="4"
              width="38"
              x="28"
              y="160"
            />
            <line
              opacity="0.75"
              stroke="var(--foreground)"
              strokeLinecap="round"
              strokeWidth="4"
              x1="47"
              x2="47"
              y1="168"
              y2="202"
            />
            <path
              d="M33 205h28"
              opacity="0.75"
              stroke="var(--foreground)"
              strokeLinecap="round"
              strokeWidth="4"
            />
            <circle cx="31" cy="208" fill="var(--foreground)" opacity="0.55" r="2.4" />
            <circle cx="47" cy="209" fill="var(--foreground)" opacity="0.55" r="2.4" />
            <circle cx="63" cy="208" fill="var(--foreground)" opacity="0.55" r="2.4" />
          </g>

          <g className="movement-cleanup-secretary-seated">
            <circle cx="50" cy="103" fill="var(--muted-foreground)" r="5" />
            <path
              d="M46 126c5-5 23-5 28 0l4 34c0 5-3 8-8 8H50c-5 0-8-3-8-8z"
              fill="var(--primary)"
              opacity="0.92"
            />
            <circle
              cx="62"
              cy="112"
              fill="var(--card)"
              r="10.5"
              stroke="var(--border)"
              strokeWidth="1.5"
            />
            <path
              d="M51 112c0-9 5-15 12-15 8 0 13 6 12 15-2-5-6-7-12-7-5 0-9 2-12 7z"
              fill="var(--muted-foreground)"
            />
            <circle cx="67" cy="112" fill="var(--foreground)" opacity="0.8" r="1.3" />
            <path
              d="M65 118c2 1 4 1 6 0"
              stroke="var(--muted-foreground)"
              strokeLinecap="round"
              strokeWidth="1.2"
            />
            <path
              d="M57 127l5 7 5-7"
              stroke="var(--card)"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2.5"
            />
            <path
              d="M76 132q13 8 16 18"
              opacity="0.95"
              stroke="var(--primary)"
              strokeLinecap="round"
              strokeWidth="5.5"
            />
            <circle
              cx="92"
              cy="151"
              fill="var(--card)"
              r="3.5"
              stroke="var(--border)"
              strokeWidth="1.2"
            />
          </g>

          <g>
            <rect
              fill="var(--secondary)"
              height="6"
              rx="3"
              stroke="var(--border)"
              strokeWidth="1.5"
              width="106"
              x="22"
              y="154"
            />
            <path
              d="M35 160v54M114 160v54"
              stroke="var(--secondary)"
              strokeLinecap="round"
              strokeWidth="4.5"
            />
            <rect
              fill="var(--muted)"
              height="38"
              rx="3"
              stroke="var(--border)"
              strokeWidth="1.2"
              width="28"
              x="29"
              y="172"
            />
            <line
              opacity="0.65"
              stroke="var(--muted-foreground)"
              strokeLinecap="round"
              strokeWidth="1.2"
              x1="35"
              x2="51"
              y1="184"
              y2="184"
            />
            <line
              opacity="0.65"
              stroke="var(--muted-foreground)"
              strokeLinecap="round"
              strokeWidth="1.2"
              x1="35"
              x2="47"
              y1="193"
              y2="193"
            />
          </g>

          <g>
            <rect
              fill="var(--card)"
              height="22"
              rx="2"
              stroke="var(--border)"
              strokeWidth="1.4"
              width="34"
              x="68"
              y="132"
            />
            <line
              opacity="0.8"
              stroke="var(--border)"
              strokeLinecap="round"
              strokeWidth="3"
              x1="63"
              x2="107"
              y1="154"
              y2="154"
            />
            <rect
              fill="var(--primary)"
              height="2"
              opacity="0.6"
              rx="1"
              width="17"
              x="72"
              y="137"
            />
            <rect
              fill="var(--muted-foreground)"
              height="2"
              opacity="0.5"
              rx="1"
              width="23"
              x="72"
              y="142"
            />
            <rect
              fill="var(--muted-foreground)"
              height="2"
              opacity="0.5"
              rx="1"
              width="13"
              x="72"
              y="147"
            />
          </g>

          <g>
            <g transform="rotate(-5 115 147)">
              <rect
                fill="var(--card)"
                height="13"
                rx="1.5"
                stroke="var(--border)"
                strokeWidth="1.2"
                width="22"
                x="104"
                y="141"
              />
              <line
                opacity="0.5"
                stroke="var(--muted-foreground)"
                strokeLinecap="round"
                strokeWidth="1"
                x1="108"
                x2="121"
                y1="145"
                y2="145"
              />
              <line
                opacity="0.5"
                stroke="var(--muted-foreground)"
                strokeLinecap="round"
                strokeWidth="1"
                x1="108"
                x2="118"
                y1="149"
                y2="149"
              />
            </g>
            <rect
              fill="var(--card)"
              height="13"
              rx="1.5"
              stroke="var(--border)"
              strokeWidth="1.2"
              width="22"
              x="106"
              y="143"
            />
          </g>

          <g className="movement-cleanup-secretary-walking">
            <path
              d="M-6 -44L-8 -3M6 -44L8 -3"
              opacity="0.75"
              stroke="var(--foreground)"
              strokeLinecap="round"
              strokeWidth="4.5"
            />
            <path
              d="M-13 -2h9M4 -2h9"
              stroke="var(--primary)"
              strokeLinecap="round"
              strokeWidth="4"
            />
            <path
              d="M-10 -46L-8 -74H8L10 -46Z"
              fill="var(--primary)"
              opacity="0.92"
            />
            <path
              d="M-8 -74q8-4 16 0l2 10H-10z"
              fill="var(--primary)"
              opacity="0.95"
            />
            <path
              d="M-8 -70q-8 8-4 15"
              opacity="0.95"
              stroke="var(--primary)"
              strokeLinecap="round"
              strokeWidth="5"
            />
            <circle
              cx="-13"
              cy="-53"
              fill="var(--card)"
              r="3"
              stroke="var(--border)"
              strokeWidth="1.2"
            />
            <path
              d="M8 -70q12 2 15 12"
              opacity="0.95"
              stroke="var(--primary)"
              strokeLinecap="round"
              strokeWidth="5.5"
            />
            <circle
              cx="24"
              cy="-57"
              fill="var(--card)"
              r="3.2"
              stroke="var(--border)"
              strokeWidth="1.2"
            />
            <g transform="rotate(-8 23 -56)">
              <rect
                fill="var(--card)"
                height="17"
                rx="1.5"
                stroke="var(--border)"
                strokeWidth="1.1"
                width="13"
                x="17"
                y="-65"
              />
              <line
                opacity="0.5"
                stroke="var(--muted-foreground)"
                strokeLinecap="round"
                strokeWidth="1"
                x1="20"
                x2="27"
                y1="-60"
                y2="-60"
              />
              <line
                opacity="0.5"
                stroke="var(--muted-foreground)"
                strokeLinecap="round"
                strokeWidth="1"
                x1="20"
                x2="26"
                y1="-56"
                y2="-56"
              />
            </g>
            <circle cx="-11" cy="-95" fill="var(--muted-foreground)" r="5" />
            <circle
              cx="0"
              cy="-88"
              fill="var(--card)"
              r="10"
              stroke="var(--border)"
              strokeWidth="1.5"
            />
            <path
              d="M-10 -88c0-8 4-14 10-14 7 0 12 5 11 14-2-4-5-6-10-6-5 0-8 2-11 6z"
              fill="var(--muted-foreground)"
            />
            <circle cx="4" cy="-88" fill="var(--foreground)" opacity="0.8" r="1.2" />
            <path
              d="M1 -83q3 1 5 0"
              stroke="var(--muted-foreground)"
              strokeLinecap="round"
              strokeWidth="1.1"
            />
            <path
              d="M-4 -77l4 6 4-6"
              stroke="var(--card)"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2.2"
            />
          </g>

          <g>
            <path
              d="M186 184h54l-6 34h-42z"
              fill="var(--secondary)"
              stroke="var(--border)"
              strokeWidth="1.8"
            />
            <path d="M191 188h44l-4 26h-36z" fill="var(--foreground)" opacity="0.12" />
            <g clipPath="url(#movement-cleanup-bin-clip)">
              {BIN_STRIPS.map((strip) => (
                <rect
                  className="movement-cleanup-strip"
                  fill="var(--primary)"
                  height={strip.height}
                  key={strip.x}
                  opacity="0.85"
                  rx="1.5"
                  style={{ animationDelay: strip.delay }}
                  width="3"
                  x={strip.x}
                  y="174"
                />
              ))}
            </g>
            <path
              d="M192 196l3 16M233 196l-3 16"
              opacity="0.5"
              stroke="var(--border)"
              strokeWidth="1.2"
            />
            <rect
              fill="var(--primary)"
              height="9"
              opacity="0.9"
              rx="4.5"
              width="62"
              x="182"
              y="178"
            />
          </g>

          <g>
            <rect
              className="movement-cleanup-sheet-1"
              fill="var(--card)"
              height="20"
              rx="1.5"
              stroke="var(--border)"
              strokeWidth="1.2"
              width="14"
              x="201"
              y="108"
            />
            <rect
              className="movement-cleanup-sheet-2"
              fill="var(--card)"
              height="20"
              rx="1.5"
              stroke="var(--border)"
              strokeWidth="1.2"
              width="14"
              x="210"
              y="102"
            />
          </g>

          <g className="movement-cleanup-shredder">
            <rect
              fill="var(--secondary)"
              height="42"
              rx="8"
              stroke="var(--border)"
              strokeWidth="2"
              width="58"
              x="184"
              y="136"
            />
            <rect
              fill="var(--primary)"
              height="13"
              opacity="0.9"
              rx="6.5"
              width="58"
              x="184"
              y="131"
            />
            <rect
              fill="var(--foreground)"
              height="6"
              opacity="0.88"
              rx="3"
              width="28"
              x="199"
              y="127"
            />
            <rect
              fill="var(--card)"
              height="15"
              rx="2"
              stroke="var(--border)"
              strokeWidth="1.1"
              width="20"
              x="192"
              y="149"
            />
            <g
              className="movement-cleanup-teeth"
              opacity="0.6"
              stroke="var(--muted-foreground)"
              strokeLinecap="round"
              strokeWidth="1.4"
            >
              <line x1="196" x2="196" y1="153" y2="160" />
              <line x1="201" x2="201" y1="153" y2="160" />
              <line x1="206" x2="206" y1="153" y2="160" />
            </g>
            <line
              stroke="var(--border)"
              strokeLinecap="round"
              strokeWidth="1.8"
              x1="220"
              x2="234"
              y1="154"
              y2="154"
            />
            <line
              stroke="var(--border)"
              strokeLinecap="round"
              strokeWidth="1.8"
              x1="220"
              x2="230"
              y1="160"
              y2="160"
            />
            <circle
              className="movement-cleanup-led"
              cx="234"
              cy="143"
              fill="var(--accent)"
              r="2.4"
            />
          </g>

          <g className="movement-cleanup-x">
            <circle
              cx="253"
              cy="183"
              fill="var(--destructive)"
              r="9.5"
              stroke="var(--card)"
              strokeWidth="2"
            />
            <path
              d="M249 179l8 8M257 179l-8 8"
              stroke="var(--destructive-foreground)"
              strokeLinecap="round"
              strokeWidth="2.2"
            />
          </g>

          <g>
            <rect
              fill="var(--card)"
              height="168"
              rx="8"
              stroke="var(--border)"
              strokeWidth="1.8"
              width="136"
              x="270"
              y="44"
            />
            <path
              d="M270 52a8 8 0 0 1 8-8h120a8 8 0 0 1 8 8v16h-136z"
              fill="var(--secondary)"
            />
            <circle cx="280" cy="56" fill="var(--accent)" r="2.2" />
            <circle cx="288" cy="56" fill="var(--primary)" opacity="0.75" r="2.2" />
            <circle cx="296" cy="56" fill="var(--muted-foreground)" opacity="0.65" r="2.2" />
            <text
              fill="var(--muted-foreground)"
              fontFamily="inherit"
              fontSize="8"
              fontWeight="700"
              letterSpacing="0.6"
              x="306"
              y="59"
            >
              TABELA
            </text>
            <line
              stroke="var(--border)"
              strokeWidth="1.2"
              x1="270"
              x2="406"
              y1="68"
              y2="68"
            />
            <rect
              fill="var(--muted-foreground)"
              height="3"
              opacity="0.45"
              rx="1.5"
              width="24"
              x="282"
              y="77"
            />
            <rect
              fill="var(--muted-foreground)"
              height="3"
              opacity="0.45"
              rx="1.5"
              width="34"
              x="320"
              y="77"
            />
            <rect
              fill="var(--muted-foreground)"
              height="3"
              opacity="0.45"
              rx="1.5"
              width="22"
              x="368"
              y="77"
            />

            <g className="movement-cleanup-db-row-top">
              <rect
                fill="var(--muted)"
                height="20"
                opacity="0.5"
                rx="4"
                stroke="var(--border)"
                strokeWidth="1"
                width="116"
                x="280"
                y="86"
              />
              <rect
                fill="var(--primary)"
                height="8"
                opacity="0.55"
                rx="1.5"
                width="8"
                x="286"
                y="92"
              />
              <rect
                fill="var(--muted-foreground)"
                height="4"
                opacity="0.65"
                rx="2"
                width="32"
                x="300"
                y="94"
              />
              <rect
                fill="var(--muted-foreground)"
                height="4"
                opacity="0.5"
                rx="2"
                width="22"
                x="338"
                y="94"
              />
              <rect
                fill="var(--muted-foreground)"
                height="4"
                opacity="0.5"
                rx="2"
                width="18"
                x="366"
                y="94"
              />
              <rect
                className="movement-cleanup-row-danger"
                fill="var(--destructive)"
                height="20"
                opacity="0"
                rx="4"
                width="116"
                x="280"
                y="86"
              />
              <rect
                className="movement-cleanup-row-danger-outline"
                fill="none"
                height="20"
                opacity="0"
                rx="4"
                stroke="var(--destructive)"
                strokeWidth="1.6"
                width="116"
                x="280"
                y="86"
              />
            </g>

            {MOVABLE_DB_ROWS.map((y) => (
              <g className="movement-cleanup-db-row-shift" key={y}>
                <rect
                  fill="var(--muted)"
                  height="20"
                  opacity="0.5"
                  rx="4"
                  stroke="var(--border)"
                  strokeWidth="1"
                  width="116"
                  x="280"
                  y={y}
                />
                <rect
                  fill="var(--primary)"
                  height="8"
                  opacity="0.55"
                  rx="1.5"
                  width="8"
                  x="286"
                  y={y + 6}
                />
                <rect
                  fill="var(--muted-foreground)"
                  height="4"
                  opacity="0.65"
                  rx="2"
                  width={y === 114 ? 40 : y === 142 ? 24 : 34}
                  x="300"
                  y={y + 8}
                />
                <rect
                  fill="var(--muted-foreground)"
                  height="4"
                  opacity="0.5"
                  rx="2"
                  width={y === 114 ? 20 : y === 142 ? 30 : 18}
                  x="350"
                  y={y + 8}
                />
                <rect
                  fill="var(--muted-foreground)"
                  height="4"
                  opacity="0.5"
                  rx="2"
                  width="14"
                  x="376"
                  y={y + 8}
                />
              </g>
            ))}
          </g>
        </svg>
      </div>
      <p
        aria-live="polite"
        className="text-xs leading-5 text-muted-foreground"
        role="status"
      >
        Aguardando o Oracle concluir a limpeza das tabelas…
      </p>
    </div>
  );
}
