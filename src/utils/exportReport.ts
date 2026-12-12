import { jsPDF } from 'jspdf';
import type { IncidentRecord } from '../../shared/types.ts';

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadJsonReport(incident: IncidentRecord): void {
  const payload = {
    exportedAt: new Date().toISOString(),
    incidentId: incident.id,
    createdAt: incident.createdAt,
    serviceName: incident.serviceName,
    environment: incident.environment,
    timeWindow: incident.timeWindow,
    description: incident.description,
    status: incident.status,
    compressionMetrics: incident.preprocessing.metrics,
    detectedTechnologies: incident.preprocessing.detectedTechnologies,
    topErrorGroups: incident.preprocessing.groups,
    analysis: incident.analysis,
    checklistState: incident.checklistState,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  triggerDownload(blob, `incident-report-${incident.id}.json`);
}

export function downloadCompressedLogsTxt(incident: IncidentRecord): void {
  const header = [
    `# Incident Log Analyzer - Compressed Log Export`,
    `# Incident ID: ${incident.id}`,
    `# Service: ${incident.serviceName} (${incident.environment})`,
    `# Time Window: ${incident.timeWindow}`,
    `# Original Lines: ${incident.preprocessing.metrics.originalLineCount} | Unique Patterns: ${incident.preprocessing.metrics.uniqueErrorPatterns}`,
    `# Tokens: ${incident.preprocessing.metrics.originalTokens} -> ${incident.preprocessing.metrics.compressedTokens} (${incident.preprocessing.metrics.tokenReductionPercent}% reduction, method: ${incident.preprocessing.metrics.tokenCountMethod})`,
    '',
  ].join('\n');

  const blob = new Blob([header + incident.preprocessing.compressedLog], {
    type: 'text/plain;charset=utf-8',
  });
  triggerDownload(blob, `compressed-logs-${incident.id}.txt`);
}

export function downloadPdfReport(incident: IncidentRecord): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 44;
  const maxWidth = pageWidth - margin * 2;
  let y = 52;

  const ensureSpace = (needed = 40) => {
    if (y + needed > pageHeight - 48) {
      doc.addPage();
      y = 50;
    }
  };

  const addHeading = (text: string) => {
    ensureSpace(36);
    y += 10;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text(text, margin, y);
    y += 6;
    doc.setDrawColor(203, 213, 225);
    doc.line(margin, y, pageWidth - margin, y);
    y += 14;
  };

  const addWrappedText = (text: string, fontSize = 9.5, bold = false, indent = 0) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(fontSize);
    doc.setTextColor(30, 41, 59);
    const lines = doc.splitTextToSize(text, maxWidth - indent) as string[];
    for (const line of lines) {
      ensureSpace(16);
      doc.text(line, margin + indent, y);
      y += fontSize + 4;
    }
  };

  // Title block
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(15, 23, 42);
  doc.text('Incident Investigation Report', margin, y);
  y += 20;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `ID: ${incident.id}  |  Service: ${incident.serviceName}  |  Environment: ${incident.environment}`,
    margin,
    y
  );
  y += 14;
  doc.text(
    `Time Window: ${incident.timeWindow}  |  Generated: ${new Date(incident.createdAt).toUTCString()}`,
    margin,
    y
  );
  y += 16;

  // Compression Metrics
  addHeading('1. Log Preprocessing & Compression Metrics');
  const m = incident.preprocessing.metrics;
  addWrappedText(
    `Original Lines: ${m.originalLineCount}  |  Processed Entries: ${m.processedLineCount}  |  Unique Patterns: ${m.uniqueErrorPatterns}  |  Duplicates Collapsed: ${m.duplicateEntriesIdentified}`
  );
  addWrappedText(
    `Original Tokens: ${m.originalTokens}  |  Compressed Tokens: ${m.compressedTokens}  |  Reduction: ${m.tokenReductionPercent}% (${m.tokenCountMethod === 'gemini_api' ? 'Gemini API countTokens' : 'Heuristic Estimate'})`
  );
  addWrappedText(
    `Preprocessing Time: ${m.processingTimeMs} ms  |  AI Analysis Time: ${incident.aiAnalysisTimeMs} ms`
  );

  if (incident.analysis) {
    const a = incident.analysis;
    addHeading(`2. Executive Summary (Severity: ${a.overall_severity})`);
    addWrappedText(a.incident_summary);
    addWrappedText(`Observed Window: ${a.incident_start} -> ${a.incident_end}`, 9, true);

    addHeading('3. Primary Root Cause Hypothesis');
    addWrappedText(
      `${a.primary_root_cause.title} (Confidence: ${a.primary_root_cause.confidence}% | Severity: ${a.primary_root_cause.severity})`,
      10.5,
      true
    );
    addWrappedText(a.primary_root_cause.explanation);
    if (a.primary_root_cause.why_likely) {
      addWrappedText(`Why Likely: ${a.primary_root_cause.why_likely}`);
    }
    if (a.primary_root_cause.evidence.length > 0) {
      addWrappedText('Supporting Log Evidence:', 9.5, true);
      for (const ev of a.primary_root_cause.evidence.slice(0, 6)) {
        addWrappedText(`- ${ev}`, 9, false, 10);
      }
    }

    if (a.contributing_causes.length > 0) {
      addHeading('4. Contributing Causes');
      a.contributing_causes.forEach((cc, idx) => {
        addWrappedText(
          `${idx + 1}. ${cc.title} (${cc.confidence}% confidence, ${cc.severity})`,
          9.5,
          true
        );
        addWrappedText(cc.explanation, 9, false, 10);
      });
    }

    if (a.incident_timeline.length > 0) {
      addHeading('5. Chronological Incident Timeline');
      for (const ev of a.incident_timeline.slice(0, 20)) {
        addWrappedText(
          `[${ev.timestamp}] ${ev.severity} | ${ev.service} (${ev.classification.replace('_', ' ')}): ${ev.description}`,
          9
        );
      }
    }

    if (a.suggested_next_steps.length > 0) {
      addHeading('6. Suggested Debugging Next Steps');
      for (const step of a.suggested_next_steps) {
        const done = incident.checklistState[step.id] ? '[DONE] ' : '[ ] ';
        addWrappedText(`${done}[${step.priority}] ${step.step} (${step.component})`, 9.5, true);
        if (step.command_hint) {
          addWrappedText(`Command: ${step.command_hint}`, 8.5, false, 12);
        }
      }
    }

    if (a.preventive_recommendations.length > 0) {
      addHeading('7. Preventive Recommendations');
      for (const rec of a.preventive_recommendations) {
        addWrappedText(`- [${rec.area}] ${rec.title}: ${rec.description}`, 9);
      }
    }

    if (a.missing_information.length > 0) {
      addHeading('8. Information Gaps & Uncertainty');
      for (const gap of a.missing_information) {
        addWrappedText(`- ${gap}`, 9);
      }
      addWrappedText(a.confidence_disclaimer, 8.5);
    }
  } else {
    addHeading('2. AI Analysis Status');
    addWrappedText(incident.errorMessage || 'AI analysis was not completed for this incident.');
  }

  doc.save(`incident-report-${incident.id}.pdf`);
}
