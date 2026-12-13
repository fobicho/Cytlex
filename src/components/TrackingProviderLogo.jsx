import { cn } from '../lib/utils.js';

export function TrackingProviderLogo({ provider, className }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 40 40" className={cn('h-10 w-10 shrink-0', className)}>
      {provider === 'anilist' ? (
        <>
          <path d="M5 33 17 6h6l12 27h-7l-2.4-5.9H14.3L12 33H5Zm11.8-11.2h6.4L20 13.9l-3.2 7.9Z" fill="currentColor" />
          <path d="M27.5 26.2H35V33h-7.5z" fill="#02A9FF" />
        </>
      ) : provider === 'kanpaiwiki' ? (
        <>
          <rect x="5" y="9" width="30" height="4" rx="2" fill="#C0392B" />
          <rect x="8" y="15" width="24" height="3" rx="1.5" fill="#C0392B" opacity="0.75" />
          <rect x="10" y="18" width="4" height="14" rx="1" fill="#C0392B" />
          <rect x="26" y="18" width="4" height="14" rx="1" fill="#C0392B" />
          <path d="M20 20v11M20 25.5 24 20M20 25.5 24 31" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : (
        <>
          <path d="M28.5 11C25.8 8.2 22.1 6.5 18 6.5 10.7 6.5 5.5 12.6 5.5 20S10.7 33.5 18 33.5c4.1 0 7.8-1.7 10.5-4.5" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
          <path d="M25 15 32 11 25 7" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
    </svg>
  );
}
