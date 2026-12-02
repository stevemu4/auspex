import type { SVGProps } from "react";
type Props = SVGProps<SVGSVGElement> & { size?: number };
const icon = (path: string) =>
  function Icon({ size = 18, ...props }: Props) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        {...props}
      >
        <path d={path} />
      </svg>
    );
  };
export const Activity = icon("M3 12h4l3-8 4 16 3-8h4");
export const ArrowUpRight = icon("M6 18 18 6M6 6h12v12");
export const ChevronDown = icon("m6 9 6 6 6-6");
export const Clock3 = icon("M12 8v5h4 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0");
export const Cloud = icon("M6 18a4 4 0 1 1 0-8 6 6 0 0 1 12-1 4.5 4.5 0 0 1 1 9Z");
export const LockKeyhole = icon("M5 10h14v11H5Z M8 10V6a4 4 0 0 1 8 0v4 M12 14v3");
export const RefreshCw = icon(
  "M20 7v5h-5 M4 17v-5h5 M5 8a8 8 0 0 1 14-2l1 2 M4 16l1 2a8 8 0 0 0 14-2",
);
export const Server = icon("M3 3h18v7H3Z M3 14h18v7H3Z M6 6h.1 M6 17h.1");
export const ShieldCheck = icon("M12 3 3 7v6c0 4 6 7 9 9 3-2 9-5 9-9V7Z m-4 9 3 3 5-6");
export const WifiOff = icon(
  "M2 2 20 20 M2 8a16 16 0 0 1 20 0 M5 12a11 11 0 0 1 14 0 M9 16a5 5 0 0 1 6 0 M12 20h.1",
);
