import React from 'react';

/** The TA monogram, drawn in a 110 by 57 box. Same shape as public/favicon.svg. */
export const TA_PATH =
  'M9 0H62L52 17H40L18 57H0L22 17H3Q-1 17 1 13L5 3Q6 0 9 0ZM67 0H80Q84 0 86 4L110 57H91L74 20L53 57H34L63 4Q65 0 67 0Z';

export const Logo: React.FC = () => (
  <>
    <svg width="40" height="21" viewBox="0 0 110 57" aria-hidden="true">
      <path d={TA_PATH} style={{ fill: 'var(--accent)' }} />
    </svg>
    <span>
      Type<span className="accent">Arena</span>
    </span>
  </>
);
