import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet,
} from '@/components/ui/field';
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from '@/components/ui/input-group';
import { Switch } from '@/components/ui/switch';
import { local, openTabsReport, plural, type DiagEvent, type Settings } from '@/lib/archive';
import { clearEntries, exportData, getSettings, importEntries, prune, saveSettings } from '@/store.js';

type NumberKey = 'days' | 'max' | 'staleDays';
type ToggleKey = 'windowClose' | 'diag';

function formatIdle(minutes: number) {
  if (minutes >= 1440) return `${(minutes / 1440).toFixed(1)} d`;
  if (minutes >= 60) return `${(minutes / 60).toFixed(1)} h`;
  return `${minutes} min`;
}

const RESULT = { a: 'auto-closed', m: 'closed by you', '-': 'not archived', '?': 'not archived (URL unknown)' };

export function SettingsView({ count, version }: { count: number; version: number }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [bytes, setBytes] = useState(0);
  const [diag, setDiag] = useState<DiagEvent[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [report, setReport] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  // `version` changes whenever local storage does, so this stays current.
  useEffect(() => {
    (async () => {
      setSettings((await getSettings(local)) as Settings);
      setBytes(await local.getBytesInUse(null));
      setDiag(((await local.get('diag')).diag as DiagEvent[] | undefined) ?? []);
    })();
  }, [version]);

  if (!settings) return null;

  const save = async (patch: Partial<Settings>) => {
    const next = (await saveSettings(local, patch)) as Settings;
    setSettings(next);
    if ('days' in patch || 'max' in patch) await prune(local, next);
    if (patch.diag === false) await local.remove('diag');
  };

  const numberField = (key: NumberKey, label: string, description: string, unit: string, step: number) => (
    <Field orientation="horizontal">
      <FieldContent>
        <FieldLabel htmlFor={key}>{label}</FieldLabel>
        <FieldDescription>{description}</FieldDescription>
      </FieldContent>
      <InputGroup className="w-36 shrink-0">
        <InputGroupInput
          id={key}
          key={settings[key]}
          type="number"
          min={0}
          step={step}
          defaultValue={settings[key]}
          onBlur={(ev) => {
            const value = Math.max(0, Number(ev.target.value) || 0);
            if (value !== settings[key]) save({ [key]: value });
          }}
          onKeyDown={(ev) => ev.key === 'Enter' && ev.currentTarget.blur()}
        />
        <InputGroupAddon align="inline-end">
          <InputGroupText>{unit}</InputGroupText>
        </InputGroupAddon>
      </InputGroup>
    </Field>
  );

  const toggleField = (key: ToggleKey, label: string, description: string) => (
    <Field orientation="horizontal">
      <FieldContent>
        <FieldLabel htmlFor={key}>{label}</FieldLabel>
        <FieldDescription>{description}</FieldDescription>
      </FieldContent>
      <Switch id={key} checked={settings[key]} onCheckedChange={(on) => save({ [key]: on })} />
    </Field>
  );

  const onExport = async () => {
    const blob = new Blob([JSON.stringify(await exportData(local))], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `tab-bin-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const onImport = async (file: File | undefined) => {
    if (!file) return;
    try {
      const added = await importEntries(local, JSON.parse(await file.text()));
      toast(added ? `Imported ${plural(added, 'tab')}.` : 'Nothing new to import from that file.');
    } catch {
      toast.error("That file couldn't be read. Choose a file exported from Tab Bin.");
    }
  };

  return (
    <div className="max-w-2xl py-6">
      <FieldGroup>
        <FieldSet>
          <FieldLegend>Retention</FieldLegend>
          <FieldGroup>
            {numberField('days', 'Keep closed tabs for', 'Older entries are deleted. 0 keeps them forever.', 'days', 1)}
            {numberField('max', 'Keep at most', 'The oldest entries are deleted first. 0 means no limit.', 'tabs', 100)}
          </FieldGroup>
        </FieldSet>

        <FieldSeparator />

        <FieldSet>
          <FieldLegend>Sorting</FieldLegend>
          <FieldGroup>
            {numberField(
              'staleDays',
              'Count as auto-closed after',
              "Match this to your browser's tab cleanup setting. A background tab idle for at least this long is filed under Auto-closed when it closes.",
              'days idle',
              0.5,
            )}
            {toggleField(
              'windowClose',
              'Archive tabs when their window closes',
              'Off by default, because the browser can reopen a closed window itself.',
            )}
          </FieldGroup>
        </FieldSet>

        <FieldSeparator />

        <FieldSet>
          <FieldLegend>Your data</FieldLegend>
          <FieldDescription>
            {plural(count, 'closed tab')} stored, using {(bytes / 1024).toFixed(bytes < 10_240 ? 1 : 0)} KB. Everything is
            stored on this device only. Tab Bin makes no network requests.
          </FieldDescription>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={onExport}>
              Export to file
            </Button>
            <Button variant="outline" onClick={() => fileRef.current?.click()}>
              Import from file
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(ev) => {
                onImport(ev.target.files?.[0]);
                ev.target.value = '';
              }}
            />
            <Button variant="destructive" disabled={!count} onClick={() => setConfirming(true)}>
              Delete everything
            </Button>
          </div>
        </FieldSet>

        <FieldSeparator />

        <FieldSet>
          <FieldLegend>Diagnostics</FieldLegend>
          <FieldGroup>
            {toggleField(
              'diag',
              'Record close events',
              'Keeps the last 50 closes (time, idle time and how they were sorted, no URLs) to help tune the auto-closed rule.',
            )}
            {settings.diag && (
              <pre className="max-h-80 overflow-auto rounded-lg bg-muted p-3 font-mono text-xs leading-relaxed">
                {diag.length
                  ? diag
                      .map(
                        (d) =>
                          `${new Date(d.c).toLocaleString()}  idle ${formatIdle(d.age)}  ${d.act ? 'active tab' : 'background tab'}${d.win ? '  window closing' : ''}  →  ${RESULT[d.r]}`,
                      )
                      .join('\n')
                  : 'No close events recorded yet.'}
              </pre>
            )}
            {settings.diag && (
              <Field>
                <FieldContent>
                  <FieldLabel>Open tabs report</FieldLabel>
                  <FieldDescription>
                    Lists what the browser reports for each open window and tab (site names only), to check whether profiles
                    can be told apart. Nothing is saved.
                  </FieldDescription>
                </FieldContent>
                <div>
                  <Button variant="outline" onClick={async () => setReport(await openTabsReport())}>
                    {report ? 'Refresh report' : 'Show report'}
                  </Button>
                </div>
                {report && (
                  <pre className="max-h-80 overflow-auto rounded-lg bg-muted p-3 font-mono text-xs leading-relaxed">{report}</pre>
                )}
              </Field>
            )}
          </FieldGroup>
        </FieldSet>
      </FieldGroup>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete all {plural(count, 'closed tab')}?</AlertDialogTitle>
            <AlertDialogDescription>This empties the archive. It can't be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={async () => {
                setConfirming(false);
                await clearEntries(local);
                toast('Deleted everything.');
              }}
            >
              Delete everything
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
