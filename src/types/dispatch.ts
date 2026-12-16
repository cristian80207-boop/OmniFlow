import type { Timestamp } from 'firebase/firestore';

export type DispatchStatus = 'AUTONOMOUS_OPTIMIZED' | 'FROZEN_ESCALATED';

export type EscalationStatus = 'OPEN' | 'RESOLVED';

export type EscalationPriority = 'HIGH' | 'CRITICAL';

export type AuditLogType =
  | 'SYSTEM_INITIALIZATION'
  | 'AUTONOMOUS_OPTIMIZATION'
  | 'AUTONOMOUS_FREEZE'
  | 'SUPERVISOR_RESOLUTION';

export type ResolutionActionType =
  | 'DYNAMIC_WEATHER_BYPASS'
  | 'AUTHORIZE_3PL_SWAP'
  | 'EMERGENCY_DISPATCH';

export type SimulationScenario =
  | 'NORMAL_REROUTE'
  | 'LOW_CONFIDENCE'
  | 'VIP_DELAY'
  | 'SOS'
  | 'HOS_BREACH'
  | 'AXLE_OVERWEIGHT'
  | 'CUSTOM';

export interface GeoLocation {
  lat: number;
  lng: number;
  city: string;
}

export interface TelemetryPayload {
  speed: number;
  hosRemainingMinutes: number;
  axleWeightLbs: number;
  hazmat: boolean;
  routeConfidence: number;
  predictedDelayMinutes: number;
  sosTriggered: boolean;
  vipAccount: boolean;
  currentLocation: GeoLocation;
}

export interface GuardrailViolation {
  code:
    | 'CRITICAL_SOS'
    | 'HOS_BREACH_IMMINENT'
    | 'AXLE_OVERWEIGHT'
    | 'LOW_CONFIDENCE_GATE'
    | 'VIP_SLA_BREACH'
    | 'UNABSORBABLE_DELAY';
  description: string;
  barrier: string;
}

export interface RemediationOption {
  id: string;
  type: 'REROUTE_DYNAMIC' | '3PL_SWAP' | 'EMERGENCY_DISPATCH';
  actionCode: ResolutionActionType;
  title: string;
}

export interface VehicleRecord {
  id: string;
  vehicleId: string;
  tenantId: string;
  driverName: string;
  dispatchStatus: DispatchStatus;
  origin: string;
  destination: string;
  activeEscalationId?: string | null;
  lastTelemetry: TelemetryPayload;
  lastResolution?: {
    action: ResolutionActionType;
    resolvedAt?: Timestamp | unknown;
  } | null;
  updatedAt?: Timestamp | unknown;
}

export interface EscalationRecord {
  id: string;
  tenantId: string;
  vehicleId: string;
  status: EscalationStatus;
  priority: EscalationPriority;
  rootCauses: GuardrailViolation[];
  telemetrySnapshot: TelemetryPayload;
  recommendedRemediations: RemediationOption[];
  createdAt?: Timestamp | unknown;
  resolution?: {
    action: ResolutionActionType;
    supervisor: string;
    notes: string;
    resolvedAt?: Timestamp | unknown;
  };
}

export interface AuditLogRecord {
  id: string;
  tenantId: string;
  type: AuditLogType;
  vehicleId?: string;
  escalationId?: string;
  action?: string;
  reasons?: string[];
  notes?: string;
  actor: string;
  supervisor?: string;
  confidenceScore?: number;
  deltaCorrectionMinutes?: number;
  vehicleCount?: number;
  timestamp?: Timestamp | unknown;
}

export interface TenantRecord {
  tenantId: string;
  name: string;
  ownerId: string;
}

export interface PipelineTrace {
  vehicleId: string;
  status: DispatchStatus;
  autonomousAction?: string;
  escalationId?: string;
  violations: GuardrailViolation[];
  confidence: number;
  delayMinutes: number;
  executedAt: string;
}
