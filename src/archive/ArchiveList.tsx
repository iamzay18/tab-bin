import { ArchiveIcon, HandIcon, SearchXIcon, TimerResetIcon, Trash2Icon, Undo2Icon } from 'lucide-react';
import { useEffect, useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import type { View } from '@/archive/App';
import { Favicon } from '@/components/favicon';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemTitle } from '@/components/ui/item';
import { local, plural, restore, type Entry } from '@/lib/archive';

const PAGE = 200;
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const dayKey = (ms: number) => new Date(ms).toDateString();

function dayLabel(ms: number) {
  const date = new Date(ms);
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric',
  });
}

async function remove(keys: string[]) {
  if (!keys.length) return;
  const backup = await local.get(keys);
  await local.remove(keys);
  toast(`Deleted ${plural(keys.length, 'tab')}.`, { action: { label: 'Undo', onClick: () => local.set(backup) } });
}

type RowProps = {
  entry: Entry;
  showTag: boolean;
  selected: boolean;
  onSelect: (key: string, on: boolean) => void;
};

// Icon-only row action; the label is the accessible name and the tooltip.
function RowAction({ label, destructive, onClick, children }: { label: string; destructive?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            onClick={onClick}
            className={destructive ? 'text-destructive hover:bg-destructive/10 hover:text-destructive' : undefined}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function Row({ entry, showTag, selected, onSelect }: RowProps) {
  const title = entry.t || entry.u;

  const open = (ev: MouseEvent) => {
    // Modified clicks keep the browser's own behaviour (open without restoring).
    if (ev.metaKey || ev.ctrlKey || ev.shiftKey) return;
    ev.preventDefault();
    restore([entry], true);
  };

  const move = () => {
    const { k, ...rest } = entry;
    local.set({ [k]: { ...rest, r: rest.r === 'a' ? 'm' : 'a' } });
  };

  return (
    <Item
      role="listitem"
      size="sm"
      data-selected={selected || undefined}
      className="group/row flex-nowrap gap-3 py-2 hover:bg-muted/60 data-selected:bg-muted"
    >
      <Checkbox
        checked={selected}
        onCheckedChange={(on) => onSelect(entry.k, on === true)}
        aria-label={`Select ${title}`}
        className="opacity-0 transition-opacity group-focus-within/row:opacity-100 group-hover/row:opacity-100 group-data-selecting/list:opacity-100"
      />
      <Favicon url={entry.u} />
      <ItemContent className="min-w-0 gap-0">
        <a
          href={entry.u}
          title="Restore this tab"
          onClick={open}
          className="block min-w-0 rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <ItemTitle className="block w-full truncate">{title}</ItemTitle>
          <ItemDescription className="line-clamp-none truncate text-xs">{entry.u}</ItemDescription>
        </a>
      </ItemContent>
      <ItemActions className="shrink-0">
        <div className="hidden gap-0.5 group-focus-within/row:flex group-hover/row:flex">
          <RowAction label="Restore tab" onClick={() => restore([entry], true)}>
            <Undo2Icon />
          </RowAction>
          <RowAction label={entry.r === 'a' ? 'Move to Closed by you' : 'Move to Auto-closed'} onClick={move}>
            {entry.r === 'a' ? <HandIcon /> : <TimerResetIcon />}
          </RowAction>
          <RowAction label="Delete" destructive onClick={() => remove([entry.k])}>
            <Trash2Icon />
          </RowAction>
        </div>
        {showTag && entry.r === 'a' && <Badge variant="outline">Auto</Badge>}
        <time dateTime={new Date(entry.c).toISOString()} className="w-16 text-right text-xs text-muted-foreground tabular-nums">
          {timeFmt.format(entry.c)}
        </time>
      </ItemActions>
    </Item>
  );
}

export function ArchiveList({ entries, view, query }: { entries: Entry[]; view: View; query: string }) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [limit, setLimit] = useState(PAGE);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter(
      (e) =>
        (view === 'all' || e.r === (view === 'auto' ? 'a' : 'm')) &&
        (!q || e.t.toLowerCase().includes(q) || e.u.toLowerCase().includes(q)),
    );
  }, [entries, view, query]);

  useEffect(() => setLimit(PAGE), [query]);

  // Forget selections whose entries have gone (deleted, restored, pruned).
  useEffect(() => {
    setSelected((prev) => {
      const keys = new Set(entries.map((e) => e.k));
      const next = new Set([...prev].filter((k) => keys.has(k)));
      return next.size === prev.size ? prev : next;
    });
  }, [entries]);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => ev.key === 'Escape' && setSelected(new Set());
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  const onSelect = (key: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });

  if (!rows.length) {
    const searching = query.trim() !== '';
    return (
      <Empty className="mt-16">
        <EmptyHeader>
          <EmptyMedia variant="icon">{searching ? <SearchXIcon /> : <ArchiveIcon />}</EmptyMedia>
          <EmptyTitle>{searching ? 'No matches' : 'No closed tabs yet'}</EmptyTitle>
          <EmptyDescription>
            {searching ? 'No closed tabs match your search.' : 'Tabs you close will be kept in this list.'}
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  const days: { key: string; label: string; total: number; shown: Entry[] }[] = [];
  rows.forEach((e, i) => {
    const key = dayKey(e.c);
    let day = days.at(-1);
    if (day?.key !== key) days.push((day = { key, label: dayLabel(e.c), total: 0, shown: [] }));
    day!.total++;
    if (i < limit) day!.shown.push(e);
  });

  const picked = entries.filter((e) => selected.has(e.k));

  return (
    <div className="group/list" data-selecting={selected.size > 0 || undefined}>
      {days
        .filter((day) => day.shown.length)
        .map((day) => (
          <section key={day.key} className="mt-4">
            <div className="group/day flex h-9 items-center gap-2 border-b px-3">
              <h2 className="text-sm font-medium">{day.label}</h2>
              <span className="text-sm text-muted-foreground tabular-nums">{day.total}</span>
              <Button
                variant="ghost"
                size="xs"
                className="ml-auto text-destructive opacity-0 group-hover/day:opacity-100 hover:text-destructive focus-visible:opacity-100"
                onClick={() => remove(rows.filter((e) => dayKey(e.c) === day.key).map((e) => e.k))}
              >
                Delete day
              </Button>
            </div>
            <ItemGroup className="gap-0 pt-1">
              {day.shown.map((e) => (
                <Row key={e.k} entry={e} showTag={view === 'all'} selected={selected.has(e.k)} onSelect={onSelect} />
              ))}
            </ItemGroup>
          </section>
        ))}

      {rows.length > limit && (
        <div className="mt-6 flex justify-center">
          <Button variant="outline" onClick={() => setLimit(limit + PAGE)}>
            Show more ({(rows.length - limit).toLocaleString()} left)
          </Button>
        </div>
      )}

      {selected.size > 0 && (
        <div className="fixed inset-x-0 bottom-6 z-20 flex justify-center md:left-(--sidebar-width)">
          <div className="flex items-center gap-1 rounded-xl border bg-popover p-1.5 pl-4 text-sm text-popover-foreground shadow-lg">
            <span className="mr-2 tabular-nums">{selected.size.toLocaleString()} selected</span>
            <Button variant="ghost" size="sm" onClick={() => setSelected(new Set(rows.map((e) => e.k)))}>
              Select all
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={async () => {
                await restore(picked, false);
                toast(`Restored ${plural(picked.length, 'tab')}.`);
              }}
            >
              Restore
            </Button>
            <Button variant="destructive" size="sm" onClick={() => remove(picked.map((e) => e.k))}>
              Delete
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
