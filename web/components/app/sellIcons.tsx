import type React from "react";

/** Hairline icons for the four steps: each path is a wire, drawn in order of its depth when the row scrolls in. */
export const ICONS: React.ReactNode[] = [
  <><path className="wire" data-depth="0" d="M4 12H16C24 12 24 22 30 22" /><path className="wire" data-depth="0" d="M4 32H16C24 32 24 22 30 22" /><rect className="gate" data-depth="1" x="30" y="16" width="12" height="12" /><path className="wire" data-depth="2" d="M42 22H60" /></>,
  <><rect className="wire" data-depth="0" x="16" y="8" width="28" height="28" /><path className="wire" data-depth="1" d="M22 8V2M30 8V2M38 8V2M22 36V42M30 36V42M38 36V42M16 16H10M16 28H10M44 16H50M44 28H50" /><rect className="gate" data-depth="2" x="26" y="18" width="8" height="8" /></>,
  <><path className="wire" data-depth="0" d="M8 6H52V38H8Z" /><path className="wire" data-depth="1" d="M8 16H52M8 27H52M22 6V38" /><rect className="gate" data-depth="2" x="12" y="19" width="6" height="5" /></>,
  <><circle className="wire" data-depth="0" cx="24" cy="22" r="14" /><path className="wire" data-depth="1" d="M24 14V30M19 18H27M20 26H28" /><path className="wire" data-depth="2" d="M40 10A16 16 0 0 1 40 34M46 6A22 22 0 0 1 46 38" /></>,
];
