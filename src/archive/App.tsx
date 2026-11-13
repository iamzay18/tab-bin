import { ArchiveIcon, HandIcon, SearchIcon, Settings2Icon, TimerResetIcon, type LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArchiveList } from '@/archive/ArchiveList';
import { SettingsView } from '@/archive/SettingsView';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Kbd } from '@/components/ui/kbd';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from '@/components/ui/sidebar';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useArchive } from '@/lib/archive';

export type View = 'all' | 'auto' | 'manual' | 'settings';

const VIEWS: Record<View, { label: string; title: string; icon: LucideIcon }> = {
  all: { label: 'All', title: 'All closed tabs', icon: ArchiveIcon },
  auto: { label: 'Auto-closed', title: 'Auto-closed', icon: TimerResetIcon },
  manual: { label: 'Closed by you', title: 'Closed by you', icon: HandIcon },
  settings: { label: 'Settings', title: 'Settings', icon: Settings2Icon },
};

const readView = (): View => {
  const hash = location.hash.slice(1);
  return hash in VIEWS ? (hash as View) : 'all';
};

export function App() {
  const { entries, version } = useArchive();
  const [view, setView] = useState<View>(readView);
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onHash = () => setView(readView());
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    document.title = `${VIEWS[view].title} · Tab Bin`;
  }, [view]);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const typing = (ev.target as HTMLElement).matches('input, textarea');
      if (((ev.metaKey || ev.ctrlKey) && ev.key === 'k') || (ev.key === '/' && !typing)) {
        if (!searchRef.current) return;
        ev.preventDefault();
        searchRef.current.focus();
        searchRef.current.select();
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  const counts = useMemo(() => {
    const auto = entries?.filter((e) => e.r === 'a').length ?? 0;
    const all = entries?.length ?? 0;
    return { all, auto, manual: all - auto };
  }, [entries]);

  const navItem = (id: View) => {
    const { label, icon: Icon } = VIEWS[id];
    return (
      <SidebarMenuItem key={id}>
        <SidebarMenuButton isActive={view === id} render={<a href={`#${id}`} aria-current={view === id ? 'page' : undefined} />}>
          <Icon />
          <span>{label}</span>
        </SidebarMenuButton>
        {id !== 'settings' && <SidebarMenuBadge>{counts[id].toLocaleString()}</SidebarMenuBadge>}
      </SidebarMenuItem>
    );
  };

  return (
    <TooltipProvider>
      <SidebarProvider>
        <Sidebar>
          <SidebarHeader>
            <span className="px-2 py-1.5 text-base font-semibold">Tab Bin</span>
          </SidebarHeader>
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupContent>
                <SidebarMenu>{(['all', 'auto', 'manual'] as const).map(navItem)}</SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
          <SidebarFooter>
            <SidebarMenu>{navItem('settings')}</SidebarMenu>
          </SidebarFooter>
        </Sidebar>

        <SidebarInset>
          <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-3 border-b bg-background px-4">
            <SidebarTrigger />
            <h1 className="text-base font-medium whitespace-nowrap">{VIEWS[view].title}</h1>
            {view !== 'settings' && (
              <InputGroup className="ml-auto max-w-sm">
                <InputGroupAddon>
                  <SearchIcon />
                </InputGroupAddon>
                <InputGroupInput
                  ref={searchRef}
                  type="search"
                  placeholder="Search title or URL"
                  aria-label="Search title or URL"
                  autoComplete="off"
                  value={query}
                  onChange={(ev) => setQuery(ev.target.value)}
                />
                <InputGroupAddon align="inline-end">
                  <Kbd>⌘K</Kbd>
                </InputGroupAddon>
              </InputGroup>
            )}
          </header>

          <main className="mx-auto w-full max-w-4xl px-4 pt-2 pb-24">
            {view === 'settings' ? (
              <SettingsView count={counts.all} version={version} />
            ) : (
              entries && <ArchiveList key={view} entries={entries} view={view} query={query} />
            )}
          </main>
        </SidebarInset>
        <Toaster position="bottom-center" />
      </SidebarProvider>
    </TooltipProvider>
  );
}
