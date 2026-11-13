import { useState } from 'react';
import { faviconUrl, host } from '@/lib/archive';

// Site icon, falling back to a letter tile if the browser has none cached.
export function Favicon({ url }: { url: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span className="flex size-4 shrink-0 items-center justify-center rounded-[4px] bg-muted text-[0.625rem] font-medium text-muted-foreground uppercase">
        {host(url)[0] ?? '?'}
      </span>
    );
  }
  return <img src={faviconUrl(url)} alt="" loading="lazy" className="size-4 shrink-0 rounded-[4px]" onError={() => setFailed(true)} />;
}
