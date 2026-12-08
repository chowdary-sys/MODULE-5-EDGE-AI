import React, {useCallback, useEffect, useState} from 'react';
import {
  ActiveTab,
  CaseStudyEvidence,
  MqttPipelineEvent,
  StudentProfile,
} from './edge/types';
import {TopBar} from './components/TopBar';
import {CaseStudyOximeter} from './components/CaseStudyOximeter';
import {CaseStudyBP} from './components/CaseStudyBP';
import {CaseStudyScale} from './components/CaseStudyScale';
import {StorageSecurityView} from './components/StorageSecurityView';
import {AssignmentReportView} from './components/AssignmentReportView';

const STORAGE_KEY = 'cit73_module_v_profile_v1';

const DEFAULT_PROFILE: StudentProfile = {
  name: 'Sai Kiran',
  usn: '1RV23CI001',
  driveVideoUrl: '',
  institution: 'Department of AI & Edge Computing',
  courseCode: '23CIT73 – AI Edge Computing',
};

const INITIAL_EVIDENCE: CaseStudyEvidence = {
  oximeterFirstAlertStep: null,
  oximeterFirstAlertTime: null,
  oximeterLowestSf: null,
  oximeterPeakStatus: 'NORMAL',
  oximeterSamplesProcessed: 0,
  bpFirstRiskStep: null,
  bpFirstHypotensionStep: null,
  bpLowestMap: null,
  bpModelComparison: null,
  scaleP001PeakStatus: 'CAUTION',
  scaleP002PeakStatus: 'EXTREME_CAUTION',
  scaleMaxHeatIndexF: null,
  securityTamperTested: false,
  securityTamperError: null,
  securityDecryptedAvg: null,
};

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('oximeter');
  const [editingIdentity, setEditingIdentity] = useState<boolean>(false);

  const [profile, setProfile] = useState<StudentProfile>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        return {...DEFAULT_PROFILE, ...JSON.parse(saved)};
      }
    } catch {
      // Ignore storage errors
    }
    return DEFAULT_PROFILE;
  });

  const [evidence, setEvidence] = useState<CaseStudyEvidence>(INITIAL_EVIDENCE);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
    } catch {
      // Ignore storage errors
    }
  }, [profile]);

  const handleUpdateProfile = useCallback((patch: Partial<StudentProfile>) => {
    setProfile((prev) => ({...prev, ...patch}));
  }, []);

  const handleUpdateEvidence = useCallback((patch: Partial<CaseStudyEvidence>) => {
    setEvidence((prev) => ({...prev, ...patch}));
  }, []);

  const handleRecordEvent = useCallback(
    (_ev: Omit<MqttPipelineEvent, 'id' | 'timestamp'>) => {
      // Child consoles display their dedicated MQTT pipeline streams
    },
    []
  );

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenReport={() => setActiveTab('report')}
      />

      {/* Visible Student Identity Ribbon for Screen Recording Compliance */}
      <div className="no-print bg-white border-b border-slate-200">
        <div className="max-w-[1440px] mx-auto px-6 py-2.5 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex flex-wrap items-center gap-3 text-slate-600">
            <span className="font-semibold text-slate-900">{profile.courseCode}</span>
            <span aria-hidden="true">·</span>
            <span>Module V Case Study Implementation</span>
            <span aria-hidden="true">·</span>
            <span>
              Student:{' '}
              <strong data-testid="student-name-display" className="text-slate-900">
                {profile.name || 'Not Set'}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              USN:{' '}
              <strong
                data-testid="student-usn-display"
                className="font-mono text-slate-900"
              >
                {profile.usn || 'Not Set'}
              </strong>
            </span>
          </div>

          <div className="flex items-center gap-3">
            {editingIdentity ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setEditingIdentity(false);
                }}
                className="flex flex-wrap items-center gap-2"
              >
                <label className="sr-only" htmlFor="inline-name">
                  Student Name
                </label>
                <input
                  id="inline-name"
                  type="text"
                  value={profile.name}
                  onChange={(e) => handleUpdateProfile({name: e.target.value})}
                  placeholder="Student Name"
                  className="px-2.5 py-1 text-xs bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-600"
                />
                <label className="sr-only" htmlFor="inline-usn">
                  USN
                </label>
                <input
                  id="inline-usn"
                  type="text"
                  value={profile.usn}
                  onChange={(e) => handleUpdateProfile({usn: e.target.value})}
                  placeholder="USN"
                  className="px-2.5 py-1 text-xs font-mono bg-slate-50 border border-slate-300 rounded w-32 focus:outline-none focus:border-blue-600"
                />
                <button
                  type="submit"
                  className="px-3 py-1 text-xs font-semibold text-white bg-blue-600 rounded hover:bg-blue-700 cursor-pointer"
                >
                  Save
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setEditingIdentity(true)}
                className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
              >
                Edit Name &amp; USN
              </button>
            )}
          </div>
        </div>
      </div>

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-6 py-6">
        {activeTab === 'oximeter' && (
          <CaseStudyOximeter
            onRecordEvent={handleRecordEvent}
            onUpdateEvidence={handleUpdateEvidence}
          />
        )}
        {activeTab === 'bp' && (
          <CaseStudyBP
            onRecordEvent={handleRecordEvent}
            onUpdateEvidence={handleUpdateEvidence}
          />
        )}
        {activeTab === 'scale' && (
          <CaseStudyScale
            onRecordEvent={handleRecordEvent}
            onUpdateEvidence={handleUpdateEvidence}
          />
        )}
        {activeTab === 'security' && (
          <StorageSecurityView onUpdateEvidence={handleUpdateEvidence} />
        )}
        {activeTab === 'report' && (
          <AssignmentReportView
            profile={profile}
            onUpdateProfile={handleUpdateProfile}
            evidence={evidence}
          />
        )}
      </main>
    </div>
  );
}
