const SHELF_BOOKS = [
  { x: 229, y: 35, width: 9, height: 24, fill: "var(--primary)" },
  { x: 240, y: 31, width: 11, height: 28, fill: "var(--accent)" },
  { x: 271, y: 34, width: 10, height: 25, fill: "var(--border)" },
  { x: 283, y: 32, width: 11, height: 27, fill: "var(--muted-foreground)" },
  { x: 296, y: 36, width: 9, height: 23, fill: "var(--primary)" },
  { x: 308, y: 31, width: 11, height: 28, fill: "var(--accent)" },
  { x: 322, y: 34, width: 10, height: 25, fill: "var(--border)" },
  { x: 334, y: 33, width: 7, height: 26, fill: "var(--muted-foreground)" },
  { x: 229, y: 73, width: 10, height: 26, fill: "var(--accent)" },
  { x: 241, y: 71, width: 11, height: 28, fill: "var(--primary)" },
  { x: 254, y: 74, width: 9, height: 25, fill: "var(--border)" },
  { x: 265, y: 72, width: 10, height: 27, fill: "var(--muted-foreground)" },
  { x: 294, y: 72, width: 10, height: 27, fill: "var(--accent)" },
  { x: 306, y: 71, width: 11, height: 28, fill: "var(--primary)" },
  { x: 319, y: 75, width: 10, height: 24, fill: "var(--border)" },
  { x: 331, y: 73, width: 9, height: 26, fill: "var(--muted-foreground)" },
  { x: 229, y: 115, width: 10, height: 26, fill: "var(--primary)" },
  { x: 241, y: 113, width: 11, height: 28, fill: "var(--border)" },
  { x: 254, y: 116, width: 9, height: 25, fill: "var(--accent)" },
  { x: 265, y: 114, width: 11, height: 27, fill: "var(--muted-foreground)" },
  { x: 278, y: 113, width: 10, height: 28, fill: "var(--primary)" },
  { x: 290, y: 117, width: 9, height: 24, fill: "var(--accent)" },
  { x: 319, y: 115, width: 11, height: 26, fill: "var(--border)" },
  { x: 332, y: 116, width: 8, height: 25, fill: "var(--muted-foreground)" },
] as const;

const BOX_BOOKS = [
  { x: 111, y: 88, width: 9, height: 24, fill: "var(--accent)" },
  { x: 148, y: 86, width: 10, height: 26, fill: "var(--primary)" },
  { x: 160, y: 89, width: 9, height: 23, fill: "var(--border)" },
] as const;

const FLYING_BOOKS = [
  {
    className: "restore-library-animation-book-1",
    fill: "var(--primary)",
  },
  {
    className: "restore-library-animation-book-2",
    fill: "var(--accent)",
  },
  {
    className: "restore-library-animation-book-3",
    fill: "var(--muted-foreground)",
  },
] as const;

interface LibraryTransferAnimationProps {
  operation: "export" | "import";
}

export function LibraryTransferAnimation({
  operation,
}: LibraryTransferAnimationProps) {
  const isExport = operation === "export";

  return (
    <div
      aria-hidden="true"
      className="w-[340px] max-w-full rounded-[var(--radius-control)] border border-border/60 bg-muted/30 px-3 py-2"
      data-testid={
        isExport ? "export-library-animation" : "restore-library-animation"
      }
    >
      <svg
        className={`restore-library-animation h-auto w-full ${
          isExport ? "library-transfer-animation-export" : ""
        }`}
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
          x1="18"
          x2="344"
          y1="146"
          y2="146"
        />

        <ellipse
          cx="58"
          cy="144"
          fill="var(--foreground)"
          opacity="0.08"
          rx="27"
          ry="3.5"
        />
        <ellipse
          cx="283"
          cy="144"
          fill="var(--foreground)"
          opacity="0.08"
          rx="58"
          ry="4"
        />

        <g>
          <rect
            fill="var(--card)"
            height="124"
            rx="5"
            stroke="var(--border)"
            strokeWidth="2"
            width="122"
            x="222"
            y="20"
          />
          <line
            stroke="var(--border)"
            strokeWidth="4"
            x1="226"
            x2="340"
            y1="60"
            y2="60"
          />
          <line
            stroke="var(--border)"
            strokeWidth="4"
            x1="226"
            x2="340"
            y1="100"
            y2="100"
          />
          {SHELF_BOOKS.map((book, index) => (
            <g key={`${book.x}-${book.y}-${index}`}>
              <rect
                fill={book.fill}
                height={book.height}
                opacity="0.88"
                rx="1.2"
                stroke="var(--border)"
                strokeWidth="0.7"
                width={book.width}
                x={book.x}
                y={book.y}
              />
              <line
                opacity="0.45"
                stroke="var(--card)"
                strokeLinecap="round"
                strokeWidth="1"
                x1={book.x + 2}
                x2={book.x + book.width - 2}
                y1={book.y + 5}
                y2={book.y + 5}
              />
            </g>
          ))}
        </g>

        <g>
          <rect
            fill="var(--muted)"
            height="12"
            rx="2"
            stroke="var(--border)"
            strokeWidth="1.5"
            width="68"
            x="104"
            y="102"
          />
          {BOX_BOOKS.map((book, index) => (
            <rect
              fill={book.fill}
              height={book.height}
              key={`${book.x}-${index}`}
              opacity="0.9"
              rx="1.2"
              stroke="var(--border)"
              strokeWidth="0.7"
              width={book.width}
              x={book.x}
              y={book.y}
            />
          ))}
          <rect
            fill="var(--secondary)"
            height="34"
            rx="3"
            stroke="var(--border)"
            strokeWidth="1.8"
            width="72"
            x="102"
            y="110"
          />
          <rect
            fill="var(--card)"
            height="10"
            opacity="0.7"
            rx="2"
            width="28"
            x="124"
            y="122"
          />
          <line
            opacity="0.5"
            stroke="var(--border)"
            strokeLinecap="round"
            strokeWidth="1.2"
            x1="129"
            x2="147"
            y1="127"
            y2="127"
          />
        </g>

        <g>
          <path
            d="M52 110v26M66 110v26"
            opacity="0.75"
            stroke="var(--foreground)"
            strokeLinecap="round"
            strokeWidth="6"
          />
          <path
            d="M45 141h13M61 141h13"
            stroke="var(--primary)"
            strokeLinecap="round"
            strokeWidth="5"
          />
          <path
            d="M40 74c0 12-2 23-3 35h34c-1-13-3-24-3-35-2-9-7-13-14-13s-12 4-14 13z"
            fill="var(--primary)"
            opacity="0.92"
          />
          <path
            d="M53 66l5 8 5-8"
            stroke="var(--card)"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2.5"
          />
          <circle
            cx="58"
            cy="47"
            fill="var(--card)"
            r="13"
            stroke="var(--border)"
            strokeWidth="1.8"
          />
          <circle cx="45" cy="37" fill="var(--muted-foreground)" r="6.5" />
          <path
            d="M44 42c1-9 7-14 15-14 8 0 14 5 15 14-4-5-8-6-14-5-6 1-12 3-16 5z"
            fill="var(--muted-foreground)"
          />
          <circle
            cx="53"
            cy="47"
            r="2.8"
            stroke="var(--foreground)"
            strokeWidth="1.1"
            opacity="0.65"
          />
          <circle
            cx="62"
            cy="47"
            r="2.8"
            stroke="var(--foreground)"
            strokeWidth="1.1"
            opacity="0.65"
          />
          <line
            opacity="0.65"
            stroke="var(--foreground)"
            strokeWidth="1.1"
            x1="56"
            x2="59"
            y1="47"
            y2="47"
          />
          <path
            d="M55 54c2 1 4 1 6 0"
            stroke="var(--muted-foreground)"
            strokeLinecap="round"
            strokeWidth="1.2"
          />
          <path
            d="M42 80c-7 7-8 14-7 22"
            opacity="0.85"
            stroke="var(--primary)"
            strokeLinecap="round"
            strokeWidth="6"
          />
          <circle
            cx="35"
            cy="104"
            fill="var(--card)"
            r="4"
            stroke="var(--border)"
            strokeWidth="1.4"
          />
          <g className="restore-library-animation-arm">
            <path
              d="M74 77Q88 88 104 96"
              opacity="0.95"
              stroke="var(--primary)"
              strokeLinecap="round"
              strokeWidth="6.5"
            />
            <circle
              cx="106"
              cy="98"
              fill="var(--card)"
              r="4"
              stroke="var(--border)"
              strokeWidth="1.4"
            />
          </g>
        </g>

        {FLYING_BOOKS.map((book) => (
          <g key={book.className} transform="translate(122 84)">
            <g className={book.className}>
              <rect
                fill={book.fill}
                height="28"
                rx="1.5"
                stroke="var(--border)"
                strokeWidth="0.8"
                width="11"
              />
              <line
                opacity="0.55"
                stroke="var(--card)"
                strokeLinecap="round"
                strokeWidth="1.2"
                x1="3"
                x2="8"
                y1="6"
                y2="6"
              />
              <line
                opacity="0.55"
                stroke="var(--card)"
                strokeLinecap="round"
                strokeWidth="1.2"
                x1="3"
                x2="8"
                y1="22"
                y2="22"
              />
            </g>
          </g>
        ))}
      </svg>
    </div>
  );
}
