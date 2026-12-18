interface CompanyCnpjChangeAnimationProps {
  fromCnpj: string;
  toCnpj: string;
  completed?: boolean;
}

/**
 * Minimalist illustration for the company CNPJ change: the new CNPJ enters
 * the ledger while the old one leaves toward the trash bin. With `completed`,
 * the motion stops and a confirmation seal appears over the ledger. Purely
 * decorative (aria-hidden); colors come from theme tokens and motion is
 * disabled by the reduced-motion rule in index.css.
 */
export function CompanyCnpjChangeAnimation({
  fromCnpj,
  toCnpj,
  completed = false,
}: CompanyCnpjChangeAnimationProps) {
  return (
    <div
      aria-hidden="true"
      className="w-full rounded-[var(--radius-control)] border border-border/60 bg-muted/30 px-3 py-2"
      data-completed={completed ? "true" : "false"}
      data-testid="company-cnpj-change-animation"
    >
      <svg
        className={
          completed
            ? "company-cnpj-change-animation company-cnpj-change-animation-completed h-auto w-full"
            : "company-cnpj-change-animation h-auto w-full"
        }
        fill="none"
        role="presentation"
        viewBox="0 0 600 160"
        xmlns="http://www.w3.org/2000/svg"
      >
        <line
          opacity="0.7"
          stroke="var(--border)"
          strokeLinecap="round"
          strokeWidth="1.5"
          x1="20"
          x2="580"
          y1="148"
          y2="148"
        />
        <ellipse
          cx="286"
          cy="146"
          fill="var(--foreground)"
          opacity="0.08"
          rx="92"
          ry="4"
        />
        <ellipse
          cx="524"
          cy="146"
          fill="var(--destructive)"
          opacity="0.1"
          rx="36"
          ry="4"
        />

        <g>
          <path
            d="M222 58Q254 49 286 59Q318 49 350 58V128Q318 119 286 129Q254 119 222 128Z"
            fill="var(--card)"
            stroke="var(--border)"
            strokeLinejoin="round"
            strokeWidth="2"
          />
          <line
            stroke="var(--border)"
            strokeWidth="1.5"
            x1="286"
            x2="286"
            y1="59"
            y2="129"
          />
          <path
            d="M234 72H274M234 84H270M234 96H274M234 108H264"
            opacity="0.55"
            stroke="var(--border)"
            strokeLinecap="round"
            strokeWidth="2"
          />
          <path
            d="M298 72H338M298 84H342M298 96H334M298 108H330"
            opacity="0.55"
            stroke="var(--border)"
            strokeLinecap="round"
            strokeWidth="2"
          />
          <rect
            className="company-cnpj-animation-highlight"
            fill="var(--success)"
            height="9"
            opacity="0.35"
            rx="4.5"
            width="46"
            x="232"
            y="91"
          />
          <rect
            fill="var(--muted-foreground)"
            height="9"
            opacity="0.18"
            rx="4.5"
            width="44"
            x="294"
            y="91"
          />
          <path d="M281 52h10v20l-5-5-5 5z" fill="var(--primary)" />
        </g>

        <g>
          <path
            d="M500 94H548L542 139Q541.5 143 537.5 143H510.5Q506.5 143 506 139Z"
            fill="var(--destructive)"
            opacity="0.12"
            stroke="var(--destructive)"
            strokeLinejoin="round"
            strokeWidth="2"
          />
          <rect
            fill="var(--card)"
            height="8"
            rx="4"
            stroke="var(--destructive)"
            strokeWidth="2"
            width="60"
            x="494"
            y="84"
          />
          <path
            d="M514 84V79Q514 76 517 76H531Q534 76 534 79V84"
            stroke="var(--destructive)"
            strokeLinecap="round"
            strokeWidth="2"
          />
          <path
            d="M514 102V132M524 102V135M534 102V132"
            opacity="0.65"
            stroke="var(--destructive)"
            strokeLinecap="round"
            strokeWidth="1.5"
          />
        </g>

        <path
          d="M188 100H214"
          opacity="0.75"
          stroke="var(--success)"
          strokeDasharray="3 6"
          strokeLinecap="round"
          strokeWidth="2"
        />
        <path
          d="M356 100H486"
          opacity="0.75"
          stroke="var(--border)"
          strokeDasharray="3 6"
          strokeLinecap="round"
          strokeWidth="2"
        />

        <g transform="translate(24 86)">
          <g className="company-cnpj-animation-new">
            <rect
              fill="var(--success)"
              height="28"
              opacity="0.15"
              rx="7"
              stroke="var(--success)"
              strokeWidth="1.5"
              width="152"
            />
            <circle cx="14" cy="14" fill="var(--success)" r="3" />
            <text
              fill="var(--success)"
              fontFamily="var(--theme-font-mono, ui-monospace, monospace)"
              fontSize="11.5"
              fontWeight="600"
              textAnchor="middle"
              x="86"
              y="18"
            >
              {toCnpj}
            </text>
          </g>
        </g>

        <g transform="translate(330 94)">
          <g className="company-cnpj-animation-old">
            <rect
              fill="var(--card)"
              height="28"
              rx="7"
              stroke="var(--destructive)"
              strokeWidth="1.5"
              width="152"
            />
            <circle cx="14" cy="14" fill="var(--destructive)" r="3" />
            <text
              fill="var(--muted-foreground)"
              fontFamily="var(--theme-font-mono, ui-monospace, monospace)"
              fontSize="11.5"
              fontWeight="600"
              textAnchor="middle"
              x="86"
              y="18"
            >
              {fromCnpj}
            </text>
          </g>
        </g>

        {completed ? (
          <g
            className="company-cnpj-confirmation-check"
            data-testid="company-cnpj-change-confirmation"
          >
            <circle
              cx="286"
              cy="86"
              fill="var(--success)"
              opacity="0.18"
              r="36"
            />
            <circle
              cx="286"
              cy="86"
              fill="var(--success)"
              r="26"
              stroke="var(--card)"
              strokeWidth="3"
            />
            <path
              className="company-cnpj-confirmation-check-line"
              d="M274 86L283 95L299 76"
              stroke="var(--card)"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="5"
            />
          </g>
        ) : null}
      </svg>
    </div>
  );
}
