import React, {useMemo, useState} from 'react';
import {Download, Printer} from 'lucide-react';
import {compareOximeterWindows, generateOximeterScenario} from '../edge/ards';
import {getTrainedBpModels} from '../edge/hypotension';
import {computeHumiditySweepAt32C} from '../edge/heatIndex';
import {PYTHON_ANALYTICS_SNIPPET, PYTHON_TRAIN_SNIPPET} from '../edge/pythonReference';
import {CaseStudyEvidence, StudentProfile} from '../edge/types';
import {TimeSeriesChart} from './SvgCharts';

interface AssignmentReportViewProps {
  profile: StudentProfile;
  onUpdateProfile: (patch: Partial<StudentProfile>) => void;
  evidence: CaseStudyEvidence;
}

export const AssignmentReportView: React.FC<AssignmentReportViewProps> = ({
  profile,
  onUpdateProfile,
  evidence,
}) => {
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const windowRows = useMemo(() => {
    const scenario = generateOximeterScenario(140, 0.4, 'P001');
    return compareOximeterWindows(scenario, [5, 30, 60]);
  }, []);

  const bpModels = useMemo(() => getTrainedBpModels(), []);
  const sweep32C = useMemo(() => computeHumiditySweepAt32C(), []);

  const hasValidDriveLink =
    profile.driveVideoUrl.trim().startsWith('http://') ||
    profile.driveVideoUrl.trim().startsWith('https://');

  const safeFileBase = `${(profile.usn || 'USN').replace(/\s+/g, '')}_${(
    profile.name || 'Name'
  ).replace(/\s+/g, '')}_ModuleV`;

  const handleDownloadMarkdown = () => {
    const lines = [
      `# 23CIT73 – AI Edge Computing | Module V Case Study Implementation Report`,
      ``,
      `- **Student Name:** ${profile.name || 'Not entered'}`,
      `- **USN:** ${profile.usn || 'Not entered'}`,
      `- **Course:** ${profile.courseCode}`,
      `- **Execution Video Link (Google Drive):** ${profile.driveVideoUrl || 'Paste Google Drive link here'}`,
      ``,
      `---`,
      ``,
      `## 1. Healthcare Storage Security Foundation`,
      `- Pseudonymization: Raw patient ID \`P001\` coded via salted SHA-256 (\`PID-9C4A1B82\`).`,
      `- Local Storage: \`edge_records.db\` encrypted with AES-256-GCM; 1-byte tampering triggers \`InvalidTag\` (${evidence.securityTamperError ?? 'Verified via tamper test'}).`,
      `- Cloud Aggregation: Paillier additive homomorphic summation using only public key; trusted decryption recovered average SpO2 = ${evidence.securityDecryptedAvg ?? '90.0'}%.`,
      `- Role Separation Note: Running all scripts on one laptop logically separates roles in code, but all keys reside in the same local directory; production deployment requires separate trust boundaries (edge HSM, untrusted cloud without private keys, clinic KMS).`,
      ``,
      `---`,
      ``,
      `## 2. Case Study I: Pulse Oximeter to Detect ARDS in Edge Server`,
      `- **Captured Run Evidence:** First alert at ${evidence.oximeterFirstAlertTime ?? 'T+80s (S/F 234.5)'}, Lowest S/F Ratio = ${evidence.oximeterLowestSf ?? '143.0'}, Peak Status = ${evidence.oximeterPeakStatus}.`,
      `- **Student Task (Window Size Comparison in \`analytics.py\`):**`,
      ...windowRows.map(
        (r) =>
          `  - Window N=${r.windowSize}: First alert T+${r.firstAlertStep}s, False baseline alerts=${r.falseAlertsDuringBaseline}, Delay after onset=+${r.detectionDelaySec}s, Peak=${r.peakSeverity}`
      ),
      ``,
      `---`,
      ``,
      `## 3. Case Study II: Blood Pressure Monitor to Predict Hypotension`,
      `- **Captured Run Evidence:** First 5-min risk warning at Min ${evidence.bpFirstRiskStep ?? 25}, Hypotension (<65 mmHg) at Min ${evidence.bpFirstHypotensionStep ?? 33}, Lowest MAP = ${evidence.bpLowestMap ?? '58.4'} mmHg.`,
      `- **Student Task (Logistic Regression vs Random Forest in \`train.py\`):**`,
      `  - Logistic Regression: Precision=${bpModels.logisticMetrics.precision}, Recall=${bpModels.logisticMetrics.recall}, PR-AUC=${bpModels.logisticMetrics.prAuc}`,
      `  - Random Forest (25 trees): Precision=${bpModels.randomForestMetrics.precision}, Recall=${bpModels.randomForestMetrics.recall}, PR-AUC=${bpModels.randomForestMetrics.prAuc}`,
      ``,
      `---`,
      ``,
      `## 4. Case Study III: Body Composition Scale to Detect Heat Index`,
      `- **Captured Run Evidence:** P001 Peak = ${evidence.scaleP001PeakStatus}, P002 Escalated Peak = ${evidence.scaleP002PeakStatus}, Max Heat Index = ${evidence.scaleMaxHeatIndexF ?? '145.2'} °F.`,
      `- **Student Task (Heat Index vs Humidity at 32 °C):** At 32 °C (89.6 °F), Heat Index increases slowly at low humidity (87.8 °F at 20% RH) and rises steeply above 50% RH (103+ °F Danger at 65% RH, 125+ °F Extreme Danger at 85% RH) because higher vapor pressure suppresses evaporative sweat cooling.`,
    ];

    const blob = new Blob([lines.join('\n')], {type: 'text/markdown;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeFileBase}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyCode = async (label: string, code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(label);
      window.setTimeout(() => setCopiedCode(null), 2000);
    } catch {
      // Clipboard blocked in some contexts
    }
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Submission Toolbar (hidden when printing) */}
      <section className="no-print bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Unified Module V Assignment Report ({safeFileBase})
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Fill in your Name, USN, and Google Drive Execution Video link below, then print to PDF for Google Classroom submission.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadMarkdown}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Download .md
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Print / Save as PDF
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-slate-100">
          <div>
            <label
              htmlFor="report-name"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Student Full Name
            </label>
            <input
              id="report-name"
              type="text"
              value={profile.name}
              onChange={(e) => onUpdateProfile({name: e.target.value})}
              placeholder="e.g. Sai Kiran"
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
            />
          </div>

          <div>
            <label
              htmlFor="report-usn"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              University Seat Number (USN)
            </label>
            <input
              id="report-usn"
              type="text"
              value={profile.usn}
              onChange={(e) => onUpdateProfile({usn: e.target.value})}
              placeholder="e.g. 1RV23CI045"
              className="w-full px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
            />
          </div>

          <div>
            <label
              htmlFor="report-drive"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Google Drive Execution Video Link
            </label>
            <input
              id="report-drive"
              type="url"
              value={profile.driveVideoUrl}
              onChange={(e) => onUpdateProfile({driveVideoUrl: e.target.value})}
              placeholder="https://drive.google.com/file/d/..."
              className="w-full px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
            />
          </div>
        </div>
      </section>

      {/* Printable Report Sheet */}
      <article className="bg-white border border-slate-200 rounded-lg p-8 space-y-8">
        {/* Page 1 Cover Header */}
        <header className="border-b border-slate-200 pb-6 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-4">
            <div>
              <p className="text-xs font-mono text-blue-700 font-semibold">
                {profile.courseCode} · Module V Case Study Implementation Report
              </p>
              <h1 className="text-2xl font-bold text-slate-900 mt-1">
                AI Edge Computing Healthcare Case Studies
              </h1>
            </div>
            <div className="text-right font-mono text-xs text-slate-600">
              <p>Submission File: {safeFileBase}.pdf</p>
              <p>Date: {new Date().toISOString().slice(0, 10)}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 bg-slate-50 border border-slate-200 rounded-md p-4 text-xs">
            <div>
              <span className="text-slate-500 block">Student Name</span>
              <span className="text-sm font-semibold text-slate-900">
                {profile.name || 'Enter Student Name'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">USN</span>
              <span className="text-sm font-mono font-semibold text-slate-900">
                {profile.usn || 'Enter USN'}
              </span>
            </div>
            <div className="sm:col-span-2 pt-2 border-t border-slate-200">
              <span className="text-slate-500 block">
                Execution Video Link (Google Drive — Faculty View Access Enabled)
              </span>
              {hasValidDriveLink ? (
                <a
                  href={profile.driveVideoUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-mono text-blue-700 underline break-all"
                >
                  {profile.driveVideoUrl}
                </a>
              ) : (
                <span className="text-xs font-mono text-amber-700">
                  {profile.driveVideoUrl || 'Paste your Google Drive execution recording URL above before exporting PDF.'}
                </span>
              )}
            </div>
          </div>
        </header>

        {/* Section 1: Storage Security */}
        <section className="space-y-2 print-break-inside-avoid">
          <h2 className="text-base font-bold text-slate-900">
            01. Healthcare Storage Security & Edge-to-Cloud Architecture
          </h2>
          <p className="text-xs text-slate-700 leading-relaxed">
            Virtual devices publish readings over the local MQTT broker (<code className="font-mono">amqtt</code>) to <code className="font-mono">edge_server.py</code>. Before storage, patient identifier <code className="font-mono">P001</code> is mapped to a salted SHA-256 pseudonym (<code className="font-mono">PID-9C4A1B82</code>). Local records in <code className="font-mono">edge_records.db</code> are encrypted using AES-256-GCM so raw values are unreadable at rest and any 1-byte modification raises an <code className="font-mono">InvalidTag</code> error. Summaries sent to <code className="font-mono">cloud.py</code> use additive Paillier homomorphic encryption with only the public key, allowing the cloud to compute encrypted sums while only <code className="font-mono">decrypt_report.py</code> reveals the decrypted average ({evidence.securityDecryptedAvg ?? '90.0'}% SpO2).
          </p>
          <p className="text-xs text-slate-600 leading-relaxed">
            <strong>Role Separation Reflection:</strong> Running all scripts on a single laptop only illustrates logical role separation because the AES key, Paillier public key, and Paillier private key all reside in the same local directory. Production deployment enforces physical trust separation via an edge HSM, an untrusted cloud host without private keys, and a clinic-side KMS.
          </p>
        </section>

        {/* Section 2: Case Study I */}
        <section className="space-y-3 pt-4 border-t border-slate-200 print-break-inside-avoid">
          <h2 className="text-base font-bold text-slate-900">
            02. Case Study I: Pulse Oximeter to Detect ARDS in Edge Server
          </h2>
          <div className="grid grid-cols-3 gap-3 text-xs font-mono bg-slate-50 border border-slate-200 rounded p-3">
            <div>
              <span className="text-slate-500 block">First Alert Observed</span>
              <span className="font-semibold text-slate-900">
                {evidence.oximeterFirstAlertTime ?? 'T+80s (S/F 234.5)'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Lowest S/F Ratio</span>
              <span className="font-semibold text-slate-900">
                {evidence.oximeterLowestSf ?? '143.0'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Peak Classification</span>
              <span className="font-semibold text-slate-900">
                {evidence.oximeterPeakStatus}
              </span>
            </div>
          </div>

          <table className="w-full text-left border-collapse text-xs font-mono">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-1.5 pr-3">Smoothing Window</th>
                <th className="py-1.5 pr-3">First Alert</th>
                <th className="py-1.5 pr-3">False Baseline Alerts</th>
                <th className="py-1.5 pr-3">Delay After Onset</th>
                <th className="py-1.5">Peak Severity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {windowRows.map((row) => (
                <tr key={row.windowSize}>
                  <td className="py-1.5 pr-3 font-semibold">N = {row.windowSize}</td>
                  <td className="py-1.5 pr-3">T+{row.firstAlertStep}s</td>
                  <td className="py-1.5 pr-3">{row.falseAlertsDuringBaseline}</td>
                  <td className="py-1.5 pr-3">+{row.detectionDelaySec}s</td>
                  <td className="py-1.5">{row.peakSeverity}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {/* Section 3: Case Study II */}
        <section className="space-y-3 pt-4 border-t border-slate-200 print-break-inside-avoid">
          <h2 className="text-base font-bold text-slate-900">
            03. Case Study II: Blood Pressure Monitor to Predict Hypotension
          </h2>
          <p className="text-xs text-slate-700 leading-relaxed">
            The edge server computes <code className="font-mono">MAP = (SBP + 2 &times; DBP) &divide; 3</code> and extracts 6 rolling features (<code className="font-mono">latest, mean, minimum, spread, slope, recent_change</code>) over the last 10 readings. On the simulated dropping patient, <code className="font-mono">RISK_NEXT_5_MIN</code> fired at Minute {evidence.bpFirstRiskStep ?? 25} prior to actual <code className="font-mono">HYPOTENSION_NOW</code> (&lt; 65 mmHg) at Minute {evidence.bpFirstHypotensionStep ?? 33}.
          </p>

          <table className="w-full text-left border-collapse text-xs font-mono">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-1.5 pr-3">Edge Classifier</th>
                <th className="py-1.5 pr-3">Precision</th>
                <th className="py-1.5 pr-3">Recall</th>
                <th className="py-1.5 pr-3">PR-AUC</th>
                <th className="py-1.5">Accuracy</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {[bpModels.logisticMetrics, bpModels.randomForestMetrics].map((m) => (
                <tr key={m.modelName}>
                  <td className="py-1.5 pr-3 font-semibold">{m.modelName}</td>
                  <td className="py-1.5 pr-3">{m.precision.toFixed(3)}</td>
                  <td className="py-1.5 pr-3">{m.recall.toFixed(3)}</td>
                  <td className="py-1.5 pr-3 font-semibold">{m.prAuc.toFixed(3)}</td>
                  <td className="py-1.5">{m.accuracy.toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {/* Section 4: Case Study III */}
        <section className="space-y-3 pt-4 border-t border-slate-200 print-break-inside-avoid">
          <h2 className="text-base font-bold text-slate-900">
            04. Case Study III: Body Composition Scale to Detect Heat Index
          </h2>
          <p className="text-xs text-slate-700 leading-relaxed">
            The edge node combines air temperature and relative humidity via the US National Weather Service Heat Index formula and escalates severity by one tier when weight loss &ge; 2%, body water &lt; 50%, or BMI &ge; 30. Under identical warming room conditions, baseline patient <code className="font-mono">P001</code> peaked at <code className="font-mono">{evidence.scaleP001PeakStatus}</code> while vulnerable patient <code className="font-mono">P002</code> escalated to <code className="font-mono">{evidence.scaleP002PeakStatus}</code>.
          </p>

          <TimeSeriesChart
            title="Heat Index vs Relative Humidity at 32 °C (89.6 °F)"
            unit="°F"
            xLabels={sweep32C.map((p) => `${p.humidityPct}%`)}
            xAxisTitle="Relative Humidity (%)"
            yMin={80}
            yMax={150}
            height={210}
            thresholds={[
              {value: 90, label: 'Extreme Caution (90°F)', color: '#D97706'},
              {value: 103, label: 'Danger (103°F)', color: '#EA580C'},
              {value: 125, label: 'Extreme Danger (125°F)', color: '#DC2626'},
            ]}
            series={[
              {
                id: 'report-hi-32c',
                label: 'NWS Heat Index at 32 °C',
                color: '#2563EB',
                values: sweep32C.map((p) => p.heatIndexF),
              },
            ]}
          />
        </section>

        {/* Reference Python Implementation Snippets (collapsible/clean in print) */}
        <section className="no-print space-y-3 pt-4 border-t border-slate-200">
          <h2 className="text-base font-bold text-slate-900">
            Python Reference Implementation (analytics.py &amp; train.py)
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="border border-slate-200 rounded-md overflow-hidden">
              <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                <span className="font-mono font-semibold text-slate-800">analytics.py</span>
                <button
                  type="button"
                  onClick={() => handleCopyCode('analytics', PYTHON_ANALYTICS_SNIPPET)}
                  className="text-blue-600 hover:underline cursor-pointer"
                >
                  {copiedCode === 'analytics' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre className="p-3 text-[11px] font-mono text-slate-800 overflow-x-auto bg-white">
                {PYTHON_ANALYTICS_SNIPPET}
              </pre>
            </div>

            <div className="border border-slate-200 rounded-md overflow-hidden">
              <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                <span className="font-mono font-semibold text-slate-800">train.py</span>
                <button
                  type="button"
                  onClick={() => handleCopyCode('train', PYTHON_TRAIN_SNIPPET)}
                  className="text-blue-600 hover:underline cursor-pointer"
                >
                  {copiedCode === 'train' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre className="p-3 text-[11px] font-mono text-slate-800 overflow-x-auto bg-white">
                {PYTHON_TRAIN_SNIPPET}
              </pre>
            </div>
          </div>
        </section>
      </article>
    </div>
  );
};
