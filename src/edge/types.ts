export type ActiveTab =
  | 'oximeter'
  | 'bp'
  | 'scale'
  | 'security'
  | 'report';

export interface StudentProfile {
  name: string;
  usn: string;
  driveVideoUrl: string;
  institution: string;
  courseCode: string;
}

export interface MqttPipelineEvent {
  id: string;
  timestamp: string;
  topic: string;
  rawPatientId: string;
  pseudonymId: string;
  deviceType: 'oximeter' | 'bp' | 'scale';
  summaryPayload: string;
  edgeStatus: string;
  severity: 'normal' | 'warning' | 'critical';
  encryptedHexPreview: string;
  paillierCipherPreview: string;
  latencyMs: number;
}

export interface CaseStudyEvidence {
  oximeterFirstAlertStep: number | null;
  oximeterFirstAlertTime: string | null;
  oximeterLowestSf: number | null;
  oximeterPeakStatus: string;
  oximeterSamplesProcessed: number;
  bpFirstRiskStep: number | null;
  bpFirstHypotensionStep: number | null;
  bpLowestMap: number | null;
  bpModelComparison: {
    logistic: ModelEvalMetrics;
    randomForest: ModelEvalMetrics;
  } | null;
  scaleP001PeakStatus: string;
  scaleP002PeakStatus: string;
  scaleMaxHeatIndexF: number | null;
  securityTamperTested: boolean;
  securityTamperError: string | null;
  securityDecryptedAvg: number | null;
}

export interface ModelEvalMetrics {
  modelName: string;
  precision: number;
  recall: number;
  prAuc: number;
  accuracy: number;
  inferenceMs: number;
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
}
