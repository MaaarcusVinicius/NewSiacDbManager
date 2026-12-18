interface CompanyDeletionAnimationProps {
  companyLabel?: string;
  completed?: boolean;
}

/**
 * Minimalist illustration for the company deletion progress: the company
 * card leaves the database ledger and drops into the trash bin. Purely
 * decorative (aria-hidden); colors come from theme tokens and motion is
 * disabled by the reduced-motion rule in index.css. Base visual for the
 * delete flow, following the same language as CompanyCnpjChangeAnimation.
 */
export function CompanyDeletionAnimation({
  companyLabel,
  completed = false,
}: CompanyDeletionAnimationProps) {
  return (
    <div
      aria-hidden="true"
      className="w-full rounded-[var(--radius-control)] border border-border/60 bg-muted/30 px-3 py-2"
      data-completed={completed ? "true" : "false"}
      data-testid="company-deletion-animation"
    >
      <svg
        className={
          completed
            ? "company-deletion-animation company-deletion-animation-completed h-auto w-full"
            : "company-deletion-animation h-auto w-full"
        }
        fill="none"
        role="presentation"
        viewBox="0 0 600 150"
        xmlns="http://www.w3.org/2000/svg"
      >
        <title>{companyLabel ? `Excluindo ${companyLabel}` : "Excluindo empresa"}</title>
        <line
          opacity="0.7"
          stroke="var(--border)"
          strokeLinecap="round"
          strokeWidth="1.5"
          x1="20"
          x2="580"
          y1="138"
          y2="138"
        />

        <g>
          <ellipse
            cx="126"
            cy="134"
            fill="var(--foreground)"
            opacity="0.08"
            rx="66"
            ry="4"
          />
          <path
            d="M82 64C82 57 102 52 126 52C150 52 170 57 170 64V122C170 129 150 134 126 134C102 134 82 129 82 122Z"
            fill="var(--card)"
            stroke="var(--border)"
            strokeWidth="2"
          />
          <ellipse
            cx="126"
            cy="64"
            fill="var(--secondary)"
            stroke="var(--border)"
            strokeWidth="2"
            rx="44"
            ry="12"
          />
          <path
            d="M82 88C82 95 102 100 126 100C150 100 170 95 170 88M82 110C82 117 102 122 126 122C150 122 170 117 170 110"
            opacity="0.55"
            stroke="var(--border)"
            strokeWidth="1.6"
          />
          <circle cx="126" cy="64" fill="var(--primary)" opacity="0.85" r="4" />
        </g>

        <path
          d="M190 96H430"
          opacity="0.65"
          stroke="var(--destructive)"
          strokeDasharray="3 7"
          strokeLinecap="round"
          strokeWidth="2"
        />

        <g transform="translate(238 50)">
          <g className="company-deletion-animation-card">
            <rect
              fill="var(--card)"
              height="58"
              rx="7"
              stroke="var(--destructive)"
              strokeWidth="1.6"
              width="112"
            />
            <rect
              fill="var(--destructive)"
              height="9"
              opacity="0.8"
              rx="4.5"
              width="78"
              x="10"
              y="10"
            />
            <path
              d="M12 30H100M12 40H84M12 50H58"
              opacity="0.5"
              stroke="var(--border)"
              strokeLinecap="round"
              strokeWidth="3"
            />
            <circle cx="102" cy="14.5" fill="var(--card)" opacity="0.7" r="2" />
          </g>
        </g>

        <g transform="translate(452 42)">
          <ellipse
            cx="60"
            cy="96"
            fill="var(--destructive)"
            opacity="0.1"
            rx="48"
            ry="4"
          />
          <path
            d="M22 46H98L90 96H30Z"
            fill="var(--destructive)"
            opacity="0.12"
            stroke="var(--destructive)"
            strokeLinejoin="round"
            strokeWidth="2"
          />
          <rect
            fill="var(--card)"
            height="10"
            rx="5"
            stroke="var(--destructive)"
            strokeWidth="2"
            width="90"
            x="15"
            y="34"
          />
          <path
            d="M40 34V27Q40 23 44 23H76Q80 23 80 27V34"
            stroke="var(--destructive)"
            strokeLinecap="round"
            strokeWidth="2"
          />
          <path
            d="M36 58L38 84M52 58L52 86M68 58L68 86M84 58L82 84"
            opacity="0.6"
            stroke="var(--destructive)"
            strokeLinecap="round"
            strokeWidth="1.6"
          />
        </g>

        <g className="company-deletion-animation-particles" opacity="0.7">
          <circle cx="388" cy="76" fill="var(--destructive)" r="2.5" />
          <circle cx="410" cy="94" fill="var(--destructive)" r="2" />
          <circle cx="426" cy="70" fill="var(--destructive)" r="1.8" />
        </g>
      </svg>
      {companyLabel ? (
        <p className="mt-1 truncate text-center text-xs text-muted-foreground">
          {companyLabel}
        </p>
      ) : null}
    </div>
  );
}
