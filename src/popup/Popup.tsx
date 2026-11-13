import { Favicon } from '@/components/favicon';
import { Button } from '@/components/ui/button';
import { Item, ItemContent, ItemDescription, ItemGroup, ItemTitle } from '@/components/ui/item';
import { host, restore, useArchive } from '@/lib/archive';

const RECENT = 8;

export function Popup() {
  const { entries } = useArchive();
  if (!entries) return null;
  const recent = entries.slice(0, RECENT);

  return (
    <div className="flex w-88 flex-col gap-1 p-2">
      {recent.length ? (
        <ItemGroup className="gap-0">
          {recent.map((e) => (
            <Item
              key={e.k}
              role="listitem"
              size="xs"
              className="flex-nowrap"
              render={
                <a
                  href={e.u}
                  title="Restore this tab"
                  onClick={async (ev) => {
                    ev.preventDefault();
                    await restore([e], true);
                    window.close();
                  }}
                />
              }
            >
              <Favicon url={e.u} />
              <ItemContent className="min-w-0">
                <ItemTitle className="block w-full truncate">{e.t || e.u}</ItemTitle>
                <ItemDescription className="line-clamp-none truncate">{host(e.u)}</ItemDescription>
              </ItemContent>
            </Item>
          ))}
        </ItemGroup>
      ) : (
        <p className="px-2 py-6 text-center text-sm text-muted-foreground">No closed tabs yet.</p>
      )}
      <Button
        variant="outline"
        className="w-full"
        onClick={async () => {
          await chrome.tabs.create({ url: chrome.runtime.getURL('archive.html') });
          window.close();
        }}
      >
        Open archive
      </Button>
    </div>
  );
}
