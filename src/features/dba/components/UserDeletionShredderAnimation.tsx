const SHREDDER_SHEETS = [{ delay: "0s" }, { delay: "-1.4s" }] as const;

const SHREDDER_STRIPS = [
  { x: 158, height: 9, delay: "-0.05s" },
  { x: 164, height: 12, delay: "-0.75s" },
  { x: 170, height: 10, delay: "-1.45s" },
  { x: 176, height: 13, delay: "-0.35s" },
  { x: 182, height: 9, delay: "-1.15s" },
  { x: 188, height: 12, delay: "-1.95s" },
  { x: 194, height: 10, delay: "-0.9s" },
  { x: 200, height: 11, delay: "-1.65s" },
  { x: 206, height: 13, delay: "-2.35s" },
  { x: 212, height: 9, delay: "-0.55s" },
] as const;

export function UserDeletionShredderAnimation() {
  return (
    <div className="flex flex-col items-center gap-1.5">
      <div
        aria-hidden="true"
        className="w-full max-w-[340px] rounded-[var(--radius-control)] border border-border/60 bg-muted/30 px-3 py-2"
        data-testid="user-deletion-shredder-animation"
      >
        <svg
          className="shredder-animation h-auto w-full"
          fill="none"
          role="presentation"
          viewBox="0 0 360 152"
          xmlns="http://www.w3.org/2000/svg"
        >
          <line
            opacity="0.7"
            stroke="var(--border)"
            strokeLinecap="round"
            strokeWidth="1.5"
            x1="24"
            x2="336"
            y1="146"
            y2="146"
          />

          <ellipse
            cx="76"
            cy="144"
            fill="var(--foreground)"
            opacity="0.08"
            rx="30"
            ry="4"
          />

          <g>
            <path
              d="M68 108v27M84 108v27"
              opacity="0.75"
              stroke="var(--foreground)"
              strokeLinecap="round"
              strokeWidth="6"
            />
            <path
              d="M61 141h13M79 141h13"
              stroke="var(--primary)"
              strokeLinecap="round"
              strokeWidth="5"
            />
            <path
              d="M57 74c0 12-2 24-3 36h40c-1-14-3-26-3-36-2-9-8-13-17-13s-15 4-17 13z"
              fill="var(--primary)"
              opacity="0.92"
            />
            <path
              d="M70 66l5 8 5-8"
              stroke="var(--card)"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2.5"
            />
            <circle
              cx="75"
              cy="46"
              fill="var(--card)"
              r="14"
              stroke="var(--border)"
              strokeWidth="1.8"
            />
            <circle cx="60" cy="37" fill="var(--muted-foreground)" r="7" />
            <path
              d="M61 40c1-9 7-14 15-14 9 0 15 5 16 15-4-5-8-7-15-6-6 1-10 3-13 8z"
              fill="var(--muted-foreground)"
            />
            <circle
              cx="82"
              cy="46"
              fill="var(--foreground)"
              opacity="0.8"
              r="1.3"
            />
            <path
              d="M84 52c2 1 4 1 6 0"
              stroke="var(--muted-foreground)"
              strokeLinecap="round"
              strokeWidth="1.2"
            />
            <path
              d="M58 78c-8 6-11 13-10 21"
              opacity="0.85"
              stroke="var(--primary)"
              strokeLinecap="round"
              strokeWidth="6.5"
            />
            <circle
              cx="48"
              cy="100"
              fill="var(--card)"
              r="4"
              stroke="var(--border)"
              strokeWidth="1.4"
            />
            <g transform="rotate(-8 40 88)">
              <rect
                fill="var(--card)"
                height="17"
                rx="2"
                stroke="var(--border)"
                strokeWidth="1.2"
                width="22"
                x="30"
                y="82"
              />
              <rect
                fill="var(--card)"
                height="17"
                rx="2"
                stroke="var(--border)"
                strokeWidth="1.2"
                width="22"
                x="32"
                y="78"
              />
              <line
                opacity="0.45"
                stroke="var(--muted-foreground)"
                strokeLinecap="round"
                strokeWidth="1"
                x1="36"
                x2="48"
                y1="84"
                y2="84"
              />
            </g>
          </g>

          {SHREDDER_SHEETS.map((sheet) => (
            <g key={sheet.delay} transform="translate(132 22)">
              <g
                className="shredder-animation-sheet"
                style={{ animationDelay: sheet.delay }}
              >
                <rect
                  fill="var(--card)"
                  height="28"
                  rx="2"
                  stroke="var(--border)"
                  strokeWidth="1.4"
                  width="20"
                />
                <line
                  opacity="0.5"
                  stroke="var(--muted-foreground)"
                  strokeLinecap="round"
                  strokeWidth="1.2"
                  x1="4"
                  x2="16"
                  y1="7"
                  y2="7"
                />
                <line
                  opacity="0.5"
                  stroke="var(--muted-foreground)"
                  strokeLinecap="round"
                  strokeWidth="1.2"
                  x1="4"
                  x2="16"
                  y1="11"
                  y2="11"
                />
                <line
                  opacity="0.5"
                  stroke="var(--muted-foreground)"
                  strokeLinecap="round"
                  strokeWidth="1.2"
                  x1="4"
                  x2="12"
                  y1="15"
                  y2="15"
                />
              </g>
            </g>
          ))}

          <g className="shredder-animation-arm">
            <path
              d="M93 77Q112 70 126 50"
              opacity="0.95"
              stroke="var(--primary)"
              strokeLinecap="round"
              strokeWidth="7"
            />
            <circle
              cx="127"
              cy="48"
              fill="var(--card)"
              r="4.5"
              stroke="var(--border)"
              strokeWidth="1.5"
            />
          </g>

          {SHREDDER_STRIPS.map((strip) => (
            <rect
              className="shredder-animation-strip"
              fill="var(--primary)"
              height={strip.height}
              key={strip.x}
              opacity="0.85"
              rx="1.5"
              style={{ animationDelay: strip.delay }}
              width="3"
              x={strip.x}
              y="96"
            />
          ))}

          <g className="shredder-animation-machine">
            <rect
              fill="var(--secondary)"
              height="50"
              rx="9"
              stroke="var(--border)"
              strokeWidth="2"
              width="84"
              x="148"
              y="50"
            />
            <rect
              fill="var(--primary)"
              height="11"
              opacity="0.9"
              rx="5.5"
              width="84"
              x="148"
              y="50"
            />
            <rect
              fill="var(--foreground)"
              height="6"
              opacity="0.88"
              rx="3"
              width="40"
              x="170"
              y="47"
            />
            <rect
              fill="var(--card)"
              height="17"
              rx="3"
              stroke="var(--border)"
              strokeWidth="1.2"
              width="34"
              x="159"
              y="68"
            />
            <g
              className="shredder-animation-teeth"
              opacity="0.6"
              stroke="var(--muted-foreground)"
              strokeLinecap="round"
              strokeWidth="1.6"
            >
              <line x1="165" x2="165" y1="73" y2="80" />
              <line x1="173" x2="173" y1="73" y2="80" />
              <line x1="181" x2="181" y1="73" y2="80" />
              <line x1="189" x2="189" y1="73" y2="80" />
            </g>
            <circle
              className="shredder-animation-led"
              cx="213"
              cy="62"
              fill="var(--accent)"
              r="2.5"
            />
            <line
              stroke="var(--border)"
              strokeLinecap="round"
              strokeWidth="2"
              x1="203"
              x2="221"
              y1="76"
              y2="76"
            />
            <line
              stroke="var(--border)"
              strokeLinecap="round"
              strokeWidth="2"
              x1="203"
              x2="214"
              y1="82"
              y2="82"
            />
            <rect
              fill="var(--foreground)"
              height="4"
              opacity="0.18"
              rx="2"
              width="52"
              x="164"
              y="99"
            />
          </g>

          <g>
            <ellipse
              cx="189"
              cy="146"
              fill="var(--foreground)"
              opacity="0.08"
              rx="46"
              ry="4"
            />
            <path
              d="M151 116h76l-7 24a4 4 0 0 1-4 3h-54a4 4 0 0 1-4-3z"
              fill="var(--secondary)"
              stroke="var(--border)"
              strokeWidth="2"
            />
            <line
              opacity="0.6"
              stroke="var(--border)"
              strokeWidth="1.2"
              x1="174"
              x2="171"
              y1="124"
              y2="138"
            />
            <line
              opacity="0.6"
              stroke="var(--border)"
              strokeWidth="1.2"
              x1="204"
              x2="207"
              y1="124"
              y2="138"
            />
            <rect
              fill="var(--primary)"
              height="10"
              opacity="0.9"
              rx="5"
              width="90"
              x="144"
              y="110"
            />
            <ellipse
              cx="189"
              cy="112"
              fill="var(--card)"
              rx="36"
              ry="3.6"
              stroke="var(--border)"
              strokeWidth="1.4"
            />
            <path
              d="M172 112l4-3 4 3 4-2 3 2 5-2 2 2"
              opacity="0.55"
              stroke="var(--muted-foreground)"
              strokeLinecap="round"
              strokeWidth="1.6"
            />
          </g>
        </svg>
      </div>
      <p
        aria-live="polite"
        className="text-xs leading-5 text-muted-foreground"
        role="status"
      >
        Aguardando o Oracle concluir o DROP USER…
      </p>
    </div>
  );
}
