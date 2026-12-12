import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import { PrimaryButton } from './Button.tsx';

export type NavTab = 'overview' | 'analyze' | 'results' | 'history' | 'evaluation' | 'settings';

interface HeaderNavProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  hasActiveReport: boolean;
  activeReportLabel?: string;
}

const NAV_LINKS: { id: NavTab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'analyze', label: 'Analyze' },
  { id: 'history', label: 'History' },
  { id: 'evaluation', label: 'Evaluation' },
  { id: 'settings', label: 'Settings' },
];

export function HeaderNav({
  activeTab,
  onSelectTab,
  hasActiveReport,
  activeReportLabel,
}: HeaderNavProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const navigate = (tab: NavTab) => {
    onSelectTab(tab);
    setMobileOpen(false);
  };

  return (
    <header className="w-full bg-canvas">
      <div className="max-w-[1160px] mx-auto px-6 h-20 flex items-center justify-between gap-6">
        <button
          type="button"
          onClick={() => navigate('overview')}
          className="font-serif text-[1.5rem] leading-none tracking-[-0.03em] text-ink font-normal whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink"
        >
          Incident Log Analyzer
        </button>

        <div className="hidden md:flex items-center gap-7">
          <nav aria-label="Primary navigation" className="flex items-center gap-6">
            {NAV_LINKS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`type-body-small transition-colors duration-150 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink ${
                    isActive
                      ? 'text-ink font-medium underline underline-offset-8 decoration-ink'
                      : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}

            {hasActiveReport && (
              <button
                type="button"
                onClick={() => navigate('results')}
                aria-current={activeTab === 'results' ? 'page' : undefined}
                className={`type-body-small transition-colors duration-150 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink ${
                  activeTab === 'results'
                    ? 'text-action font-medium underline underline-offset-8 decoration-action'
                    : 'text-action hover:text-action-hover'
                }`}
              >
                {activeReportLabel || 'Active report'}
              </button>
            )}
          </nav>

          <PrimaryButton onClick={() => navigate('analyze')}>
            Analyze incident
          </PrimaryButton>
        </div>

        <div className="flex md:hidden items-center gap-3">
          <PrimaryButton onClick={() => navigate('analyze')} className="px-4 py-2">
            Analyze
          </PrimaryButton>
          <button
            type="button"
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            className="p-2 text-ink hover:bg-surface-cool rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden border-t border-b border-border-light bg-canvas px-6 py-4 space-y-2"
        >
          {NAV_LINKS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`block w-full text-left py-2 type-body ${
                  isActive ? 'text-ink font-medium underline underline-offset-4' : 'text-ink-secondary'
                }`}
              >
                {item.label}
              </button>
            );
          })}
          {hasActiveReport && (
            <button
              type="button"
              onClick={() => navigate('results')}
              className="block w-full text-left py-2 type-body text-action font-medium"
            >
              {activeReportLabel || 'Active report'}
            </button>
          )}
        </nav>
      )}
    </header>
  );
}
