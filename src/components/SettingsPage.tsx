import { useState } from 'react';
import { Check, Trash2 } from 'lucide-react';
import type { AppSettings } from '../../shared/types.ts';
import { DangerButton, PrimaryButton, SecondaryButton } from './ui/Button.tsx';
import { Input } from './ui/Input.tsx';

interface SettingsPageProps {
  settings: AppSettings;
  onSettingsSaved: (updated: AppSettings) => void;
  onHistoryCleared: () => Promise<void>;
}

export function SettingsPage({
  settings,
  onSettingsSaved,
  onHistoryCleared,
}: SettingsPageProps) {
  const [defaultTopN, setDefaultTopN] = useState(settings.defaultTopN);
  const [retentionDays, setRetentionDays] = useState(settings.retentionDays);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(false);
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ defaultTopN, retentionDays }),
      });
      const updated = await res.json();
      if (res.ok) {
        onSettingsSaved(updated);
        setSavedNotice(true);
        setTimeout(() => setSavedNotice(false), 2000);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleClearAll = async () => {
    setClearing(true);
    try {
      await fetch('/api/incidents', { method: 'DELETE' });
      await onHistoryCleared();
      setConfirmClear(false);
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-12">
      <header className="border-b border-border-light pb-8">
        <h1 className="type-section-display text-ink">Settings</h1>
        <p className="type-body-large text-ink-tertiary mt-3">
          Configure deterministic pattern caps, history retention, and inspect active server model state.
        </p>
      </header>

      <form onSubmit={handleSave} className="space-y-8 border-b border-border-light pb-10">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-8">
          <div>
            <label htmlFor="setting-topn" className="block type-label text-ink mb-2">
              Default Top N error patterns
            </label>
            <Input
              id="setting-topn"
              type="number"
              min={3}
              max={30}
              value={defaultTopN}
              onChange={(e) => setDefaultTopN(Number(e.target.value) || 10)}
              className="font-mono"
            />
            <p className="type-body-small text-ink-tertiary mt-2">
              Highest-ranked error clusters forwarded to Gemini (3–30).
            </p>
          </div>

          <div>
            <label htmlFor="setting-retention" className="block type-label text-ink mb-2">
              History retention (days)
            </label>
            <Input
              id="setting-retention"
              type="number"
              min={1}
              max={365}
              value={retentionDays}
              onChange={(e) => setRetentionDays(Number(e.target.value) || 30)}
              className="font-mono"
            />
            <p className="type-body-small text-ink-tertiary mt-2">
              Raw log uploads are never stored; compressed records purge when retention expires.
            </p>
          </div>
        </div>

        <div className="bg-surface-warm rounded-xl p-5 flex flex-wrap items-center gap-x-6 gap-y-2 type-body-small text-ink-secondary">
          <span>
            Active model: <span className="type-mono text-ink">{settings.modelName}</span> (
            {settings.startupVerified ? 'Verified' : 'Unverified'})
          </span>
          <span>
            Server key:{' '}
            <span className={settings.geminiConfigured ? 'text-action font-medium' : 'text-[#9A3412] font-medium'}>
              {settings.geminiConfigured ? 'Configured' : 'Not set'}
            </span>
          </span>
          <span>
            Upload limit: <span className="type-mono text-ink">{settings.maxUploadMb} MB</span>
          </span>
        </div>

        <div className="flex justify-end">
          <PrimaryButton type="submit" loading={saving}>
            {!saving && savedNotice && <Check className="w-4 h-4" />}
            <span>{savedNotice ? 'Saved' : 'Save settings'}</span>
          </PrimaryButton>
        </div>
      </form>

      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
        <div>
          <h2 className="type-card-headline text-ink">Purge incident history</h2>
          <p className="type-body-small text-ink-tertiary mt-1.5">
            Permanently remove all stored incident records and compressed summaries from SQLite.
          </p>
        </div>

        {!confirmClear ? (
          <DangerButton onClick={() => setConfirmClear(true)}>
            <Trash2 className="w-4 h-4" />
            <span>Delete all incidents</span>
          </DangerButton>
        ) : (
          <div className="flex items-center gap-3 shrink-0">
            <DangerButton onClick={handleClearAll} loading={clearing}>
              <span>{clearing ? 'Deleting...' : 'Confirm delete'}</span>
            </DangerButton>
            <SecondaryButton onClick={() => setConfirmClear(false)}>
              Cancel
            </SecondaryButton>
          </div>
        )}
      </section>
    </div>
  );
}
