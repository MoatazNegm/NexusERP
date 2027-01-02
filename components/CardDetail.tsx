import React from 'react';

// The small line under the figure of a card (t272): shown only on demand, so the card itself stays simple. It shows while the mouse is
// over the card, while the card has the keyboard focus, and after a tap on it (a tap gives the card the focus too; a tap elsewhere takes
// it away). Until then three grey dots stand in its place. Warnings, overdue and error marks do not belong in here: they always show.
// The card itself needs the class group/card and the properties of cardOnDemand().
export const CardDetail: React.FC<React.HTMLAttributes<HTMLDivElement> & { children?: React.ReactNode }> = ({ className = '', children, ...rest }) => (
  <div className="card-detail relative">
    <div {...rest} className={`opacity-0 group-hover/card:opacity-100 group-focus-within/card:opacity-100 transition-opacity duration-150 ${className}`}>{children}</div>
  </div>
);

// act: what a click on the card does (none: the card only shows its small line). A card that does something does it with Enter and Space too.
export const cardOnDemand = (act?: () => void): React.HTMLAttributes<HTMLElement> => ({
  tabIndex: 0,
  onClick: e => { if (!(e.target as HTMLElement).closest('button, a, input, select')) e.currentTarget.focus({ preventScroll: true }); act?.(); },
  ...(act ? {
    role: 'button',
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
      if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      act();
    },
  } : {}),
});
