import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  GuardrailViolation,
  PipelineTrace,
  RemediationOption,
  ResolutionActionType,
  TelemetryPayload,
} from '../types/dispatch';

export const DEFAULT_TENANT_ID = 'tenant-enterprise-01';
const ADMIN_EMAIL = 'crisis80215@gmail.com';

const DEFAULT_REMEDIATIONS: RemediationOption[] = [
  {
    id: 'REM-01',
    type: 'REROUTE_DYNAMIC',
    actionCode: 'DYNAMIC_WEATHER_BYPASS',
    title: 'Apply Dynamic Weather Bypass (+18mi)',
  },
  {
    id: 'REM-02',
    type: '3PL_SWAP',
    actionCode: 'AUTHORIZE_3PL_SWAP',
    title: 'Delegate Consignment to Regional 3PL Broker',
  },
  {
    id: 'REM-03',
    type: 'EMERGENCY_DISPATCH',
    actionCode: 'EMERGENCY_DISPATCH',
    title: 'Initiate Emergency Rest & Fleet Support',
  },
];

export function evaluateDeterministicGuardrails(telemetry: TelemetryPayload): {
  violations: GuardrailViolation[];
  hasViolations: boolean;
  autonomousAction: string;
} {
  const {
    hosRemainingMinutes = 600,
    axleWeightLbs = 34000,
    routeConfidence = 0.95,
    predictedDelayMinutes = 0,
    sosTriggered = false,
    vipAccount = false,
  } = telemetry;

  const violations: GuardrailViolation[] = [];

  // 1. Safety & Regulatory Barriers (DOT Compliance & Driver Safety)
  if (sosTriggered) {
    violations.push({
      code: 'CRITICAL_SOS',
      barrier: 'Safety Barrier',
      description: 'Driver activated in-cab emergency beacon.',
    });
  }
  if (hosRemainingMinutes < 45) {
    violations.push({
      code: 'HOS_BREACH_IMMINENT',
      barrier: 'DOT Barrier',
      description: `HOS remaining is ${hosRemainingMinutes}m (Threshold: <45m).`,
    });
  }
  if (axleWeightLbs > 80000) {
    violations.push({
      code: 'AXLE_OVERWEIGHT',
      barrier: 'Gross Weight Gate',
      description: `Vehicle gross weight is ${axleWeightLbs.toLocaleString()} lbs (Max legal: 80,000 lbs).`,
    });
  }

  // 2. SLA & Confidence Barriers
  if (routeConfidence < 0.85) {
    violations.push({
      code: 'LOW_CONFIDENCE_GATE',
      barrier: 'Confidence Threshold',
      description: `Optimization model confidence fell to ${(routeConfidence * 100).toFixed(1)}% (Threshold: 85%).`,
    });
  }

  if (vipAccount && predictedDelayMinutes > 30) {
    violations.push({
      code: 'VIP_SLA_BREACH',
      barrier: 'VIP Account SLA',
      description: `VIP account transit delay exceeded critical SLA tolerance (+${predictedDelayMinutes}m).`,
    });
  } else if (!vipAccount && predictedDelayMinutes >= 15) {
    violations.push({
      code: 'UNABSORBABLE_DELAY',
      barrier: 'Standard SLA Margin',
      description: `Calculated delay (+${predictedDelayMinutes}m) exceeds autonomous margin (15m).`,
    });
  }

  let autonomousAction = 'CORRIDOR_MAINTAINED';
  if (predictedDelayMinutes > 5 && predictedDelayMinutes < 15) {
    autonomousAction = 'AUTONOMOUS_CORRIDOR_RESEQUENCED';
  } else if (predictedDelayMinutes > 0 && predictedDelayMinutes <= 5) {
    autonomousAction = 'BUFFER_WINDOW_ABSORBED';
  }

  return {
    violations,
    hasViolations: violations.length > 0,
    autonomousAction,
  };
}

export async function ensureTenantWorkspace(user: User): Promise<string> {
  const isBootstrappedAdmin =
    user.email === ADMIN_EMAIL && user.emailVerified === true;

  if (isBootstrappedAdmin) {
    const tenantPath = `tenants/${DEFAULT_TENANT_ID}`;
    try {
      const tenantSnap = await getDoc(doc(db, 'tenants', DEFAULT_TENANT_ID));
      if (!tenantSnap.exists()) {
        const batch = writeBatch(db);
        batch.set(doc(db, 'tenants', DEFAULT_TENANT_ID), {
          tenantId: DEFAULT_TENANT_ID,
          name: 'OmniFlow Enterprise Operations',
          ownerId: user.uid,
          createdAt: serverTimestamp(),
        });
        batch.set(
          doc(db, 'tenants', DEFAULT_TENANT_ID, 'members', user.uid),
          {
            uid: user.uid,
            tenantId: DEFAULT_TENANT_ID,
            email: user.email || ADMIN_EMAIL,
            role: 'SYSTEM_ADMIN',
            createdAt: serverTimestamp(),
          }
        );
        await batch.commit();
      }
      return DEFAULT_TENANT_ID;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, tenantPath);
    }
  }

  // Non-admin verified user: locate existing owned tenant or provision a dedicated isolated tenant
  const ownedQueryPath = 'tenants';
  try {
    const q = query(
      collection(db, 'tenants'),
      where('ownerId', '==', user.uid),
      limit(1)
    );
    const snap = await getDocs(q);
    if (!snap.empty) {
      return snap.docs[0].id;
    }

    const customTenantId = `tenant-${user.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12)}`;
    const batch = writeBatch(db);
    batch.set(doc(db, 'tenants', customTenantId), {
      tenantId: customTenantId,
      name: `${user.displayName || 'Dispatch'} Workspace`,
      ownerId: user.uid,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'tenants', customTenantId, 'members', user.uid), {
      uid: user.uid,
      tenantId: customTenantId,
      email: user.email || 'supervisor@omniflow.internal',
      role: 'SUPERVISOR',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return customTenantId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, ownedQueryPath);
  }
}

export async function seedDemoFleet(
  tenantId: string,
  actorEmail: string
): Promise<{ seededCount: number }> {
  const vehicles = [
    {
      vehicleId: 'FL-101',
      tenantId,
      driverName: 'Marcus Vance',
      dispatchStatus: 'AUTONOMOUS_OPTIMIZED' as const,
      origin: 'Chicago, IL',
      destination: 'Omaha, NE',
      activeEscalationId: null,
      lastResolution: null,
      lastTelemetry: {
        speed: 64,
        hosRemainingMinutes: 420,
        axleWeightLbs: 34100,
        hazmat: false,
        routeConfidence: 0.96,
        predictedDelayMinutes: 2,
        sosTriggered: false,
        vipAccount: false,
        currentLocation: { lat: 41.5868, lng: -93.625, city: 'Des Moines, IA' },
      },
    },
    {
      vehicleId: 'FL-204',
      tenantId,
      driverName: 'Sarah Chen',
      dispatchStatus: 'AUTONOMOUS_OPTIMIZED' as const,
      origin: 'Dallas, TX',
      destination: 'Atlanta, GA',
      activeEscalationId: null,
      lastResolution: null,
      lastTelemetry: {
        speed: 58,
        hosRemainingMinutes: 310,
        axleWeightLbs: 76000,
        hazmat: true,
        routeConfidence: 0.91,
        predictedDelayMinutes: 4,
        sosTriggered: false,
        vipAccount: true,
        currentLocation: { lat: 32.2988, lng: -90.1848, city: 'Jackson, MS' },
      },
    },
    {
      vehicleId: 'FL-309',
      tenantId,
      driverName: 'David Rossi',
      dispatchStatus: 'AUTONOMOUS_OPTIMIZED' as const,
      origin: 'Salt Lake City, UT',
      destination: 'Reno, NV',
      activeEscalationId: null,
      lastResolution: null,
      lastTelemetry: {
        speed: 68,
        hosRemainingMinutes: 510,
        axleWeightLbs: 33500,
        hazmat: false,
        routeConfidence: 0.94,
        predictedDelayMinutes: 0,
        sosTriggered: false,
        vipAccount: false,
        currentLocation: { lat: 40.7608, lng: -115.7483, city: 'Elko, NV' },
      },
    },
  ];

  const batchPath = `tenants/${tenantId}/vehicles`;
  try {
    const batch = writeBatch(db);
    for (const veh of vehicles) {
      const ref = doc(db, 'tenants', tenantId, 'vehicles', veh.vehicleId);
      batch.set(ref, {
        ...veh,
        updatedAt: serverTimestamp(),
      });
    }

    const auditRef = doc(collection(db, 'tenants', tenantId, 'auditLogs'));
    batch.set(auditRef, {
      tenantId,
      type: 'SYSTEM_INITIALIZATION',
      action: 'DEMO_FLEET_SEEDED',
      actor: actorEmail || 'OmniFlow Setup Utility',
      vehicleCount: vehicles.length,
      timestamp: serverTimestamp(),
    });

    await batch.commit();
    return { seededCount: vehicles.length };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, batchPath);
  }
}

export async function ingestTelemetry(
  tenantId: string,
  vehicleId: string,
  telemetry: TelemetryPayload
): Promise<PipelineTrace> {
  const cleanTelemetry: TelemetryPayload = {
    speed: Math.max(0, Math.min(120, Number(telemetry.speed) || 0)),
    hosRemainingMinutes: Math.max(0, Math.min(840, Number(telemetry.hosRemainingMinutes) || 0)),
    axleWeightLbs: Math.max(10000, Math.min(140000, Number(telemetry.axleWeightLbs) || 34000)),
    hazmat: Boolean(telemetry.hazmat),
    routeConfidence: Math.max(0, Math.min(1, Number(telemetry.routeConfidence) || 0)),
    predictedDelayMinutes: Math.max(0, Math.min(360, Number(telemetry.predictedDelayMinutes) || 0)),
    sosTriggered: Boolean(telemetry.sosTriggered),
    vipAccount: Boolean(telemetry.vipAccount),
    currentLocation: telemetry.currentLocation || {
      lat: 39.7392,
      lng: -104.9903,
      city: 'Denver, CO',
    },
  };

  const evaluation = evaluateDeterministicGuardrails(cleanTelemetry);
  const vehicleRef = doc(db, 'tenants', tenantId, 'vehicles', vehicleId);
  const auditRef = doc(collection(db, 'tenants', tenantId, 'auditLogs'));
  const batchPath = `tenants/${tenantId}/vehicles/${vehicleId}`;

  try {
    const batch = writeBatch(db);

    if (evaluation.hasViolations) {
      const escalationRef = doc(collection(db, 'tenants', tenantId, 'escalations'));
      batch.set(escalationRef, {
        tenantId,
        vehicleId,
        status: 'OPEN',
        priority: cleanTelemetry.sosTriggered ? 'CRITICAL' : 'HIGH',
        rootCauses: evaluation.violations.slice(0, 10),
        telemetrySnapshot: cleanTelemetry,
        recommendedRemediations: DEFAULT_REMEDIATIONS,
        createdAt: serverTimestamp(),
      });

      batch.update(vehicleRef, {
        dispatchStatus: 'FROZEN_ESCALATED',
        lastTelemetry: cleanTelemetry,
        activeEscalationId: escalationRef.id,
        updatedAt: serverTimestamp(),
      });

      batch.set(auditRef, {
        tenantId,
        type: 'AUTONOMOUS_FREEZE',
        vehicleId,
        escalationId: escalationRef.id,
        reasons: evaluation.violations.map((v) => v.code).slice(0, 10),
        actor: 'OmniFlow AI Guardrail Engine',
        timestamp: serverTimestamp(),
      });

      await batch.commit();

      return {
        vehicleId,
        status: 'FROZEN_ESCALATED',
        escalationId: escalationRef.id,
        violations: evaluation.violations,
        confidence: cleanTelemetry.routeConfidence,
        delayMinutes: cleanTelemetry.predictedDelayMinutes,
        executedAt: new Date().toLocaleTimeString(),
      };
    }

    batch.update(vehicleRef, {
      dispatchStatus: 'AUTONOMOUS_OPTIMIZED',
      lastTelemetry: cleanTelemetry,
      activeEscalationId: null,
      updatedAt: serverTimestamp(),
    });

    batch.set(auditRef, {
      tenantId,
      type: 'AUTONOMOUS_OPTIMIZATION',
      vehicleId,
      action: evaluation.autonomousAction,
      confidenceScore: cleanTelemetry.routeConfidence,
      deltaCorrectionMinutes: cleanTelemetry.predictedDelayMinutes,
      actor: 'OmniFlow Core Agent (Level 4 Autonomy)',
      timestamp: serverTimestamp(),
    });

    await batch.commit();

    return {
      vehicleId,
      status: 'AUTONOMOUS_OPTIMIZED',
      autonomousAction: evaluation.autonomousAction,
      violations: [],
      confidence: cleanTelemetry.routeConfidence,
      delayMinutes: cleanTelemetry.predictedDelayMinutes,
      executedAt: new Date().toLocaleTimeString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, batchPath);
  }
}

export async function resolveEscalation(
  tenantId: string,
  escalationId: string,
  vehicleId: string,
  resolutionType: ResolutionActionType,
  supervisorEmail: string,
  notes: string
): Promise<void> {
  const safeNotes = (notes || `Supervisor executed ${resolutionType}`).slice(0, 500);
  const escalationRef = doc(db, 'tenants', tenantId, 'escalations', escalationId);
  const vehicleRef = doc(db, 'tenants', tenantId, 'vehicles', vehicleId);
  const auditRef = doc(collection(db, 'tenants', tenantId, 'auditLogs'));
  const path = `tenants/${tenantId}/escalations/${escalationId}`;

  try {
    const batch = writeBatch(db);

    batch.update(escalationRef, {
      status: 'RESOLVED',
      resolution: {
        action: resolutionType,
        supervisor: supervisorEmail,
        notes: safeNotes,
        resolvedAt: serverTimestamp(),
      },
    });

    batch.update(vehicleRef, {
      dispatchStatus: 'AUTONOMOUS_OPTIMIZED',
      activeEscalationId: null,
      lastResolution: {
        action: resolutionType,
        resolvedAt: serverTimestamp(),
      },
      updatedAt: serverTimestamp(),
    });

    batch.set(auditRef, {
      tenantId,
      type: 'SUPERVISOR_RESOLUTION',
      escalationId,
      vehicleId,
      action: resolutionType,
      notes: safeNotes,
      actor: supervisorEmail,
      supervisor: supervisorEmail,
      timestamp: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
