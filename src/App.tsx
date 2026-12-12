import { useCallback, useEffect, useState } from 'react';
import type {
  AppSettings,
  EvaluationRunRecord,
  EvaluationScenarioInfo,
  IncidentRecord,
} from '../shared/types.ts';
import { HeaderNav, type NavTab } from './components/ui/HeaderNav.tsx';
import { OverviewPage, type OverviewData } from './components/OverviewPage.tsx';
import { AnalyzeIncidentPage } from './components/AnalyzeIncidentPage.tsx';
import { AnalysisResultsPage } from './components/AnalysisResultsPage.tsx';
import { EvaluationPage } from './components/EvaluationPage.tsx';
import { HistoryPage } from './components/HistoryPage.tsx';
import { SettingsPage } from './components/SettingsPage.tsx';

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');

  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [incidents, setIncidents] = useState<IncidentRecord[]>([]);
  const [selectedIncident, setSelectedIncident] = useState<IncidentRecord | null>(null);
  const [scenarios, setScenarios] = useState<EvaluationScenarioInfo[]>([]);
  const [evalRuns, setEvalRuns] = useState<EvaluationRunRecord[]>([]);
  const [settings, setSettings] = useState<AppSettings>({
    defaultTopN: 10,
    retentionDays: 30,
    modelName: 'gemini-4-hydrogen',
    geminiConfigured: false,
    startupVerified: false,
    maxUploadMb: 10,
  });
  const [loading, setLoading] = useState(true);

  const refreshAll = useCallback(async () => {
    try {
      const [ovRes, incRes, scenRes, runRes, setRes] = await Promise.all([
        fetch('/api/overview'),
        fetch('/api/incidents'),
        fetch('/api/evaluation/scenarios'),
        fetch('/api/evaluation/runs'),
        fetch('/api/settings'),
      ]);
      if (ovRes.ok) setOverview(await ovRes.json());
      if (incRes.ok) setIncidents(await incRes.json());
      if (scenRes.ok) setScenarios(await scenRes.json());
      if (runRes.ok) setEvalRuns(await runRes.json());
      if (setRes.ok) setSettings(await setRes.json());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  const handleOpenIncident = (incident: IncidentRecord) => {
    setSelectedIncident(incident);
    setActiveTab('results');
    window.scrollTo({ top: 0 });
  };

  const handleOpenIncidentById = async (id: string) => {
    const res = await fetch(`/api/incidents/${id}`);
    if (res.ok) {
      const inc = await res.json();
      handleOpenIncident(inc);
    }
  };

  const handleAnalysisComplete = async (incident: IncidentRecord) => {
    setSelectedIncident(incident);
    setActiveTab('results');
    window.scrollTo({ top: 0 });
    await refreshAll();
  };

  const handleIncidentUpdated = (updated: IncidentRecord) => {
    setSelectedIncident(updated);
    setIncidents((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
  };

  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col">
      <HeaderNav
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          window.scrollTo({ top: 0 });
        }}
        hasActiveReport={Boolean(selectedIncident)}
        activeReportLabel={
          selectedIncident ? `Report · ${selectedIncident.serviceName}` : undefined
        }
      />

      <main className="flex-1 w-full">
        {activeTab === 'overview' && (
          <OverviewPage
            data={overview}
            loading={loading}
            onNavigateAnalyze={() => setActiveTab('analyze')}
            onNavigateEvaluation={() => setActiveTab('evaluation')}
            onOpenIncident={handleOpenIncident}
          />
        )}

        {activeTab !== 'overview' && (
          <div className="max-w-[1160px] mx-auto px-6 pt-10 pb-20">
            {activeTab === 'analyze' && (
              <AnalyzeIncidentPage
                defaultTopN={settings.defaultTopN}
                maxUploadMb={settings.maxUploadMb}
                onAnalysisComplete={handleAnalysisComplete}
              />
            )}

            {activeTab === 'results' && selectedIncident && (
              <AnalysisResultsPage
                incident={selectedIncident}
                onIncidentUpdated={handleIncidentUpdated}
                onBackToAnalyze={() => setActiveTab('analyze')}
              />
            )}

            {activeTab === 'history' && (
              <HistoryPage
                incidents={incidents}
                onOpenIncident={handleOpenIncident}
                onRefresh={refreshAll}
              />
            )}

            {activeTab === 'evaluation' && (
              <EvaluationPage
                scenarios={scenarios}
                runs={evalRuns}
                onRefresh={refreshAll}
                onOpenIncidentById={handleOpenIncidentById}
              />
            )}

            {activeTab === 'settings' && (
              <SettingsPage
                settings={settings}
                onSettingsSaved={(updated) => setSettings(updated)}
                onHistoryCleared={refreshAll}
              />
            )}
          </div>
        )}
      </main>
    </div>
  );
}
