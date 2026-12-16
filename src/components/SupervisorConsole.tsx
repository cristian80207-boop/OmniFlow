import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  Activity,
  AlertOctagon,
  CheckCircle2,
  Clock,
  FileCheck2,
  Radio,
  RefreshCw,
  Scale,
  Search,
  ShieldAlert,
  Sliders,
  Zap,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  ingestTelemetry,
  resolveEscalation,
  seedDemoFleet,
} from '../engine/dispatchEngine';
import type {
  AuditLogRecord,
  EscalationRecord,
  PipelineTrace,
  ResolutionActionType,
  SimulationScenario,
  TelemetryPayload,
  VehicleRecord,
} from '../types/dispatch';
import { AgentPipelinePanel } from './AgentPipelinePanel';
import { EscalationModal } from './EscalationModal';

interface SupervisorConsoleProps {
  user: User;
  tenantId: string;
  onSignOut: () => void;
}

const DEFAULT_CUSTOM_TELEMETRY: TelemetryPayload = {
  speed: 62,
  hosRemainingMinutes: 380,
  axleWeightLbs: 34000,
  hazmat: false,
  routeConfidence: 0.94,
  predictedDelayMinutes: 4,
  sosTriggered: false,
  vipAccount: false,
  currentLocation: { lat: 39.7392, lng: -104.9903, city: 'Denver, CO' },
};

const ARCHITECTURE_CHECKLIST = [
  {
    component: 'Safety Barrier',
    invariant: 'Driver SOS beacon immediately flags vehicle state as FROZEN_ESCALATED',
    status: 'Enforced in Dispatch Engine',
  },
  {
    component: 'DOT Barrier',
    invariant: 'HOS remaining below 45 min halts autonomous mutations and requests rest corridor',
    status: 'Enforced in Dispatch Engine',
  },
  {
    component: 'Gross Weight Gate',
    invariant: 'Overweight telemetry (>80,000 lbs) flags mandatory compliance escalation',
    status: 'Enforced in Dispatch Engine',
  },
  {
    component: 'Confidence Threshold',
    invariant: 'Route confidence score < 85% routes proposal to Supervisor Escalation Queue',
    status: 'Enforced in Dispatch Engine',
  },
  {
    component: 'VIP Account SLA',
    invariant: 'VIP shipments are halted on delays > 30 min (vs standard 15 min tolerance)',
    status: 'Enforced in Dispatch Engine',
  },
  {
    component: 'Firestore Isolation',
    invariant: 'Strict zero-trust rule isolation scoped to verified {tenantId} members',
    status: 'Deployed in firestore.rules',
  },
  {
    component: 'Audit Immutability',
    invariant: 'Audit log collection rejects all client-side update and delete requests',
    status: 'Deployed in firestore.rules',
  },
];

function formatTimestamp(ts: unknown): string {
  if (!ts || typeof ts !== 'object') return 'Pending';
  if ('toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    return (ts as { toDate: () => Date }).toDate().toLocaleTimeString();
  }
  return 'Just now';
}

export function SupervisorConsole({
  user,
  tenantId,
  onSignOut,
}: SupervisorConsoleProps) {
  const [vehicles, setVehicles] = useState<VehicleRecord[]>([]);
  const [escalations, setEscalations] = useState<EscalationRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [selectedVehicleId, setSelectedVehicleId] = useState('FL-101');
  const [loadingAction, setLoadingAction] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [lastTrace, setLastTrace] = useState<PipelineTrace | null>(null);

  // Filters & interactive controls
  const [fleetSearch, setFleetSearch] = useState('');
  const [fleetFilter, setFleetFilter] = useState<'ALL' | 'AUTONOMOUS' | 'FROZEN'>('ALL');
  const [escalationTab, setEscalationTab] = useState<'OPEN' | 'RESOLVED'>('OPEN');
  const [auditFilter, setAuditFilter] = useState<'ALL' | 'AUTONOMOUS_FREEZE' | 'AUTONOMOUS_OPTIMIZATION' | 'SUPERVISOR_RESOLUTION'>('ALL');
  const [inspectingEscalation, setInspectingEscalation] =
    useState<EscalationRecord | null>(null);

  // Custom telemetry testbed
  const [showCustomTelemetry, setShowCustomTelemetry] = useState(false);
  const [customPayload, setCustomPayload] = useState<TelemetryPayload>(
    DEFAULT_CUSTOM_TELEMETRY
  );

  useEffect(() => {
    const vehiclesPath = `tenants/${tenantId}/vehicles`;
    const escalationsPath = `tenants/${tenantId}/escalations`;
    const auditPath = `tenants/${tenantId}/auditLogs`;

    const unsubVehicles = onSnapshot(
      query(collection(db, vehiclesPath), limit(50)),
      (snap) => {
        const list: VehicleRecord[] = [];
        snap.forEach((d) =>
          list.push({ id: d.id, ...(d.data() as Omit<VehicleRecord, 'id'>) })
        );
        list.sort((a, b) => a.vehicleId.localeCompare(b.vehicleId));
        setVehicles(list);
        setInitialLoading(false);
        if (list.length > 0 && !list.some((v) => v.id === selectedVehicleId)) {
          setSelectedVehicleId(list[0].id);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, vehiclesPath);
      }
    );

    const unsubEscalations = onSnapshot(
      query(collection(db, escalationsPath), orderBy('createdAt', 'desc'), limit(25)),
      (snap) => {
        const list: EscalationRecord[] = [];
        snap.forEach((d) =>
          list.push({ id: d.id, ...(d.data() as Omit<EscalationRecord, 'id'>) })
        );
        setEscalations(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, escalationsPath);
      }
    );

    const unsubAudit = onSnapshot(
      query(collection(db, auditPath), orderBy('timestamp', 'desc'), limit(20)),
      (snap) => {
        const list: AuditLogRecord[] = [];
        snap.forEach((d) =>
          list.push({ id: d.id, ...(d.data() as Omit<AuditLogRecord, 'id'>) })
        );
        setAuditLogs(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, auditPath);
      }
    );

    return () => {
      unsubVehicles();
      unsubEscalations();
      unsubAudit();
    };
  }, [tenantId]);

  const handleSeedFleet = async () => {
    setLoadingAction(true);
    setFeedback(null);
    try {
      const res = await seedDemoFleet(
        tenantId,
        user.email || 'supervisor@omniflow.internal'
      );
      setFeedback({
        type: 'success',
        text: `Demo fleet seeded (${res.seededCount} units initialized in ${tenantId}).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to seed demo fleet.',
      });
    } finally {
      setLoadingAction(false);
    }
  };

  const triggerSimulation = async (scenario: SimulationScenario) => {
    if (!selectedVehicleId || vehicles.length === 0) {
      setFeedback({
        type: 'error',
        text: 'No active fleet units found. Seed the initial fleet first.',
      });
      return;
    }

    setLoadingAction(true);
    setFeedback(null);

    const selectedVeh = vehicles.find((v) => v.id === selectedVehicleId);
    const baseLocation = selectedVeh?.lastTelemetry?.currentLocation || {
      lat: 39.7392,
      lng: -104.9903,
      city: 'Denver, CO',
    };

    let payload: TelemetryPayload = {
      speed: 62,
      hosRemainingMinutes: 380,
      axleWeightLbs: 34000,
      hazmat: selectedVeh?.lastTelemetry?.hazmat ?? false,
      routeConfidence: 0.94,
      predictedDelayMinutes: 4,
      sosTriggered: false,
      vipAccount: selectedVeh?.lastTelemetry?.vipAccount ?? false,
      currentLocation: baseLocation,
    };

    if (scenario === 'NORMAL_REROUTE') {
      payload.routeConfidence = 0.92;
      payload.predictedDelayMinutes = 8;
      payload.vipAccount = false;
    } else if (scenario === 'LOW_CONFIDENCE') {
      payload.routeConfidence = 0.74;
      payload.predictedDelayMinutes = 12;
    } else if (scenario === 'VIP_DELAY') {
      payload.vipAccount = true;
      payload.predictedDelayMinutes = 35;
    } else if (scenario === 'SOS') {
      payload.sosTriggered = true;
      payload.speed = 0;
    } else if (scenario === 'HOS_BREACH') {
      payload.hosRemainingMinutes = 32;
      payload.predictedDelayMinutes = 5;
    } else if (scenario === 'AXLE_OVERWEIGHT') {
      payload.axleWeightLbs = 84500;
      payload.predictedDelayMinutes = 3;
    } else if (scenario === 'CUSTOM') {
      payload = { ...customPayload, currentLocation: baseLocation };
    }

    try {
      const trace = await ingestTelemetry(tenantId, selectedVehicleId, payload);
      setLastTrace(trace);
      setFeedback({
        type: 'success',
        text:
          trace.status === 'FROZEN_ESCALATED'
            ? `${selectedVehicleId} frozen by guardrail (${trace.violations.map((v) => v.code).join(', ')}). Escalation #${trace.escalationId?.slice(0, 6)} created.`
            : `${selectedVehicleId} executed ${trace.autonomousAction} at ${(trace.confidence * 100).toFixed(0)}% confidence.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Telemetry ingestion failed.',
      });
    } finally {
      setLoadingAction(false);
    }
  };

  const handleResolveTicket = async (
    escalation: EscalationRecord,
    actionType: ResolutionActionType,
    notes = ''
  ) => {
    setLoadingAction(true);
    setFeedback(null);
    try {
      await resolveEscalation(
        tenantId,
        escalation.id,
        escalation.vehicleId,
        actionType,
        user.email || 'supervisor@omniflow.internal',
        notes || `Supervisor executed ${actionType} at ${new Date().toLocaleTimeString()}`
      );
      setInspectingEscalation(null);
      setFeedback({
        type: 'success',
        text: `Escalation #${escalation.id.slice(0, 6)} resolved via ${actionType}. Vehicle ${escalation.vehicleId} returned to autonomous loop.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to resolve escalation.',
      });
    } finally {
      setLoadingAction(false);
    }
  };

  // KPI metrics
  const activeCount = vehicles.length;
  const autonomousCount = vehicles.filter(
    (v) => v.dispatchStatus === 'AUTONOMOUS_OPTIMIZED'
  ).length;
  const escalatedCount = vehicles.filter(
    (v) => v.dispatchStatus === 'FROZEN_ESCALATED'
  ).length;
  const autoRate = activeCount ? Math.round((autonomousCount / activeCount) * 100) : 100;
  const openEscalations = escalations.filter((e) => e.status === 'OPEN');
  const resolvedEscalations = escalations.filter((e) => e.status === 'RESOLVED');

  const filteredVehicles = useMemo(() => {
    return vehicles.filter((v) => {
      if (fleetFilter === 'AUTONOMOUS' && v.dispatchStatus !== 'AUTONOMOUS_OPTIMIZED') {
        return false;
      }
      if (fleetFilter === 'FROZEN' && v.dispatchStatus !== 'FROZEN_ESCALATED') {
        return false;
      }
      if (fleetSearch.trim()) {
        const q = fleetSearch.toLowerCase();
        return (
          v.vehicleId.toLowerCase().includes(q) ||
          v.driverName.toLowerCase().includes(q) ||
          v.origin.toLowerCase().includes(q) ||
          v.destination.toLowerCase().includes(q) ||
          (v.lastTelemetry?.currentLocation?.city || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [vehicles, fleetFilter, fleetSearch]);

  const displayedEscalations =
    escalationTab === 'OPEN' ? openEscalations : resolvedEscalations;

  const filteredAuditLogs = useMemo(() => {
    if (auditFilter === 'ALL') return auditLogs;
    return auditLogs.filter((l) => l.type === auditFilter);
  }, [auditLogs, auditFilter]);

  const selectedVehicleObj = vehicles.find((v) => v.id === selectedVehicleId);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Three-Zone Top Bar Contract */}
      <header className="bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between gap-8">
        <a
          href="#top"
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          OmniFlow Dispatch
        </a>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          <a
            href="#fleet-grid"
            className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            Fleet Grid
          </a>
          <a
            href="#pipeline"
            className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            Pipeline
          </a>
          <a
            href="#escalations"
            className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            Escalations
          </a>
          <a
            href="#audit-trail"
            className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            Audit Trail
          </a>
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onSignOut}
            className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Sign Out
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <main id="top" className="max-w-7xl mx-auto px-6 py-6 space-y-6">
        {/* Workspace Context & Seed Toolbar */}
        <section className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-2 border-b border-slate-200">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 text-balance">
              Autonomous Multi-Agent Supervisory Console
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              <span>Tenant: {tenantId}</span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span>Supervisor: {user.email}</span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span>Deterministic Guardrails Active</span>
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleSeedFleet}
              disabled={loadingAction}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                activeCount === 0
                  ? 'bg-slate-900 hover:bg-slate-800 text-white'
                  : 'bg-white hover:bg-slate-100 text-slate-800 border border-slate-300'
              }`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingAction ? 'animate-spin' : ''}`} />
              <span>{activeCount === 0 ? 'Seed Initial Fleet' : 'Reset Demo Fleet'}</span>
            </button>
          </div>
        </section>

        {/* Feedback Banner */}
        {feedback && (
          <div
            role="status"
            className={`p-3.5 rounded-lg text-xs flex items-center justify-between border ${
              feedback.type === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
            }`}
          >
            <span>{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-xs font-semibold underline ml-4 whitespace-nowrap shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* 4-Column KPI Strip */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white p-4 rounded-xl border border-slate-200 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">Active Fleet</p>
              <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                {activeCount}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">Monitored units</p>
            </div>
            <div className="p-2.5 bg-slate-100 text-slate-700 rounded-lg">
              <Radio className="w-5 h-5" />
            </div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-slate-200 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">Autonomous Ratio</p>
              <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                {autoRate}%
              </p>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {autonomousCount} of {activeCount} active
              </p>
            </div>
            <div className="p-2.5 bg-slate-100 text-slate-700 rounded-lg">
              <Zap className="w-5 h-5" />
            </div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-slate-200 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">Active Escalations</p>
              <p
                className={`text-2xl font-bold mt-1 tabular-nums ${
                  openEscalations.length > 0 ? 'text-amber-700' : 'text-slate-900'
                }`}
              >
                {openEscalations.length}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                {escalatedCount > 0 ? 'Supervisor review needed' : 'No active freezes'}
              </p>
            </div>
            <div
              className={`p-2.5 rounded-lg ${
                openEscalations.length > 0
                  ? 'bg-amber-50 text-amber-700'
                  : 'bg-slate-100 text-slate-700'
              }`}
            >
              <ShieldAlert className="w-5 h-5" />
            </div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-slate-200 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">System Safety Gate</p>
              <p className="text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
                100%
              </p>
              <p className="text-xs text-slate-500 mt-0.5">Zero-trust rules enforced</p>
            </div>
            <div className="p-2.5 bg-emerald-50 text-emerald-700 rounded-lg">
              <FileCheck2 className="w-5 h-5" />
            </div>
          </div>
        </section>

        {/* Interactive Telemetry Testbed / Simulator */}
        <section className="bg-white p-5 rounded-xl border border-slate-200 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Sliders className="w-4 h-4 text-slate-600" />
                <span>Telemetry Ingestion Barrier Simulator</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Dispatch synthetic telemetry payloads to test deterministic guardrails and automated freeze states
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label
                htmlFor="target-vehicle-select"
                className="text-xs font-medium text-slate-600"
              >
                Target Vehicle
              </label>
              <select
                id="target-vehicle-select"
                value={selectedVehicleId}
                onChange={(e) => setSelectedVehicleId(e.target.value)}
                disabled={vehicles.length === 0}
                className="text-xs font-semibold bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-slate-900"
              >
                {vehicles.length === 0 ? (
                  <option value="">No units seeded</option>
                ) : (
                  vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.vehicleId} ({v.driverName})
                    </option>
                  ))
                )}
              </select>

              <button
                type="button"
                onClick={() => setShowCustomTelemetry((prev) => !prev)}
                className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {showCustomTelemetry ? 'Hide Custom Inputs' : 'Custom Payload'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            <button
              type="button"
              onClick={() => triggerSimulation('NORMAL_REROUTE')}
              disabled={loadingAction || vehicles.length === 0}
              className="px-3 py-2 text-xs font-medium bg-slate-50 hover:bg-slate-100 disabled:opacity-50 text-slate-800 rounded-lg border border-slate-200 flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>Normal Re-Route</span>
            </button>

            <button
              type="button"
              onClick={() => triggerSimulation('LOW_CONFIDENCE')}
              disabled={loadingAction || vehicles.length === 0}
              className="px-3 py-2 text-xs font-medium bg-amber-50 hover:bg-amber-100 disabled:opacity-50 text-amber-900 rounded-lg border border-amber-200 flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <AlertOctagon className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span>Low Confidence</span>
            </button>

            <button
              type="button"
              onClick={() => triggerSimulation('VIP_DELAY')}
              disabled={loadingAction || vehicles.length === 0}
              className="px-3 py-2 text-xs font-medium bg-slate-50 hover:bg-slate-100 disabled:opacity-50 text-slate-800 rounded-lg border border-slate-200 flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Clock className="w-3.5 h-3.5 text-slate-700 shrink-0" />
              <span>VIP Delay (&gt;30m)</span>
            </button>

            <button
              type="button"
              onClick={() => triggerSimulation('HOS_BREACH')}
              disabled={loadingAction || vehicles.length === 0}
              className="px-3 py-2 text-xs font-medium bg-amber-50 hover:bg-amber-100 disabled:opacity-50 text-amber-900 rounded-lg border border-amber-200 flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Clock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              <span>HOS (&lt;45m)</span>
            </button>

            <button
              type="button"
              onClick={() => triggerSimulation('AXLE_OVERWEIGHT')}
              disabled={loadingAction || vehicles.length === 0}
              className="px-3 py-2 text-xs font-medium bg-amber-50 hover:bg-amber-100 disabled:opacity-50 text-amber-900 rounded-lg border border-amber-200 flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Scale className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              <span>Overweight (&gt;80k)</span>
            </button>

            <button
              type="button"
              onClick={() => triggerSimulation('SOS')}
              disabled={loadingAction || vehicles.length === 0}
              className="px-3 py-2 text-xs font-medium bg-rose-50 hover:bg-rose-100 disabled:opacity-50 text-rose-900 rounded-lg border border-rose-200 flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <ShieldAlert className="w-3.5 h-3.5 text-rose-600 shrink-0" />
              <span>Driver SOS</span>
            </button>
          </div>

          {showCustomTelemetry && (
            <div className="pt-4 border-t border-slate-200 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 items-end">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  HOS Left (min)
                </label>
                <input
                  type="number"
                  min={0}
                  max={840}
                  value={customPayload.hosRemainingMinutes}
                  onChange={(e) =>
                    setCustomPayload((p) => ({
                      ...p,
                      hosRemainingMinutes: Number(e.target.value),
                    }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Axle Weight (lbs)
                </label>
                <input
                  type="number"
                  min={10000}
                  max={140000}
                  step={500}
                  value={customPayload.axleWeightLbs}
                  onChange={(e) =>
                    setCustomPayload((p) => ({
                      ...p,
                      axleWeightLbs: Number(e.target.value),
                    }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Confidence (0–1)
                </label>
                <input
                  type="number"
                  min={0}
                  max={1}
                  step={0.01}
                  value={customPayload.routeConfidence}
                  onChange={(e) =>
                    setCustomPayload((p) => ({
                      ...p,
                      routeConfidence: Number(e.target.value),
                    }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Delay (min)
                </label>
                <input
                  type="number"
                  min={0}
                  max={360}
                  value={customPayload.predictedDelayMinutes}
                  onChange={(e) =>
                    setCustomPayload((p) => ({
                      ...p,
                      predictedDelayMinutes: Number(e.target.value),
                    }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 py-2">
                <input
                  type="checkbox"
                  checked={customPayload.vipAccount}
                  onChange={(e) =>
                    setCustomPayload((p) => ({ ...p, vipAccount: e.target.checked }))
                  }
                />
                <span>VIP Account</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700 py-2">
                <input
                  type="checkbox"
                  checked={customPayload.sosTriggered}
                  onChange={(e) =>
                    setCustomPayload((p) => ({ ...p, sosTriggered: e.target.checked }))
                  }
                />
                <span>SOS Triggered</span>
              </label>
              <button
                type="button"
                disabled={loadingAction || vehicles.length === 0}
                onClick={() => triggerSimulation('CUSTOM')}
                className="px-4 py-2 text-xs font-semibold bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Ingest Custom
              </button>
            </div>
          )}
        </section>

        {/* Stage 1-3 Multi-Agent Pipeline Inspector */}
        <AgentPipelinePanel
          selectedVehicle={selectedVehicleObj}
          lastTrace={lastTrace}
        />

        {/* Fleet Grid & Escalation Queue */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
          {/* Active Fleet Grid */}
          <section
            id="fleet-grid"
            className="lg:col-span-2 bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col"
          >
            <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Fleet Dispatch Grid</h2>
                <p className="text-xs text-slate-500">
                  Live operational states and autonomous route adaptations
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={fleetSearch}
                    onChange={(e) => setFleetSearch(e.target.value)}
                    placeholder="Filter unit or city..."
                    aria-label="Filter vehicles"
                    className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 w-44"
                  />
                </div>

                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  {(['ALL', 'AUTONOMOUS', 'FROZEN'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setFleetFilter(tab)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        fleetFilter === tab
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab === 'ALL'
                        ? 'All'
                        : tab === 'AUTONOMOUS'
                        ? 'Autonomous'
                        : 'Frozen'}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Vehicle / Driver</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">HOS Left</th>
                    <th className="px-4 py-3 font-semibold">Confidence</th>
                    <th className="px-4 py-3 font-semibold text-right">Delay</th>
                    <th className="px-4 py-3 font-semibold">Location</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {initialLoading ? (
                    Array.from({ length: 3 }).map((_, idx) => (
                      <tr key={idx} className="animate-pulse">
                        <td className="px-4 py-3.5" colSpan={6}>
                          <div className="h-4 bg-slate-100 rounded w-full" />
                        </td>
                      </tr>
                    ))
                  ) : filteredVehicles.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="text-center py-10 px-4 text-slate-500">
                        <p className="text-xs font-medium text-slate-700">
                          {vehicles.length === 0
                            ? 'No fleet units provisioned in this tenant.'
                            : 'No vehicles match your current filter.'}
                        </p>
                        {vehicles.length === 0 && (
                          <button
                            type="button"
                            onClick={handleSeedFleet}
                            disabled={loadingAction}
                            className="mt-3 px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors"
                          >
                            Seed Initial Fleet
                          </button>
                        )}
                      </td>
                    </tr>
                  ) : (
                    filteredVehicles.map((v) => {
                      const tel = v.lastTelemetry;
                      const isEscalated = v.dispatchStatus === 'FROZEN_ESCALATED';
                      const isSelected = v.id === selectedVehicleId;

                      return (
                        <tr
                          key={v.id}
                          onClick={() => setSelectedVehicleId(v.id)}
                          className={`cursor-pointer transition-colors ${
                            isEscalated
                              ? 'bg-rose-50/40 hover:bg-rose-50/70'
                              : isSelected
                              ? 'bg-slate-50'
                              : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900">
                              {v.vehicleId}
                              {tel?.vipAccount && (
                                <span className="ml-1.5 text-[11px] font-medium text-slate-500">
                                  · VIP
                                </span>
                              )}
                              {tel?.hazmat && (
                                <span className="ml-1 text-[11px] font-medium text-amber-700">
                                  · Hazmat
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500">{v.driverName}</div>
                          </td>

                          <td className="px-4 py-3">
                            {isEscalated ? (
                              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700 whitespace-nowrap">
                                <AlertOctagon className="w-3.5 h-3.5 shrink-0" />
                                <span>Frozen Escalated</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 whitespace-nowrap">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                <span>Autonomous</span>
                              </span>
                            )}
                          </td>

                          <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">
                            {tel?.hosRemainingMinutes != null
                              ? `${Math.floor(tel.hosRemainingMinutes / 60)}h ${
                                  tel.hosRemainingMinutes % 60
                                }m`
                              : 'N/A'}
                          </td>

                          <td className="px-4 py-3">
                            {tel?.routeConfidence != null ? (
                              <div className="flex items-center gap-2">
                                <div className="w-12 bg-slate-200 rounded h-1.5 overflow-hidden">
                                  <div
                                    className={`h-1.5 ${
                                      tel.routeConfidence >= 0.85
                                        ? 'bg-slate-900'
                                        : 'bg-amber-500'
                                    }`}
                                    style={{ width: `${tel.routeConfidence * 100}%` }}
                                  />
                                </div>
                                <span className="font-mono text-[11px] font-medium text-slate-700 tabular-nums">
                                  {(tel.routeConfidence * 100).toFixed(0)}%
                                </span>
                              </div>
                            ) : (
                              'N/A'
                            )}
                          </td>

                          <td className="px-4 py-3 text-right font-mono tabular-nums">
                            <span
                              className={`font-medium ${
                                (tel?.predictedDelayMinutes ?? 0) >= 15
                                  ? 'text-rose-700'
                                  : 'text-slate-700'
                              }`}
                            >
                              +{tel?.predictedDelayMinutes ?? 0}m
                            </span>
                          </td>

                          <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                            {tel?.currentLocation?.city || 'En Route'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Supervisor Escalation Queue */}
          <section
            id="escalations"
            className="bg-white rounded-xl border border-slate-200 flex flex-col"
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Escalation Queue</h2>
                <p className="text-xs text-slate-500">
                  {openEscalations.length} open · {resolvedEscalations.length} resolved
                </p>
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setEscalationTab('OPEN')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    escalationTab === 'OPEN'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Open
                </button>
                <button
                  type="button"
                  onClick={() => setEscalationTab('RESOLVED')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    escalationTab === 'RESOLVED'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Resolved
                </button>
              </div>
            </div>

            <div className="p-4 space-y-3 overflow-y-auto max-h-[460px] flex-1">
              {displayedEscalations.length === 0 ? (
                <div className="text-center py-12 text-slate-500 space-y-1.5">
                  <CheckCircle2 className="w-7 h-7 mx-auto text-slate-300" />
                  <p className="text-xs font-medium text-slate-700">
                    {escalationTab === 'OPEN'
                      ? 'No active barrier violations.'
                      : 'No resolved escalations recorded yet.'}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    All units operating within autonomous safety thresholds.
                  </p>
                </div>
              ) : (
                displayedEscalations.map((esc) => {
                  const isOpen = esc.status === 'OPEN';
                  return (
                    <div
                      key={esc.id}
                      className={`p-3.5 rounded-lg border space-y-2.5 ${
                        isOpen
                          ? 'border-rose-200 bg-rose-50/40'
                          : 'border-slate-200 bg-slate-50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="text-xs font-bold text-slate-900">
                            {esc.vehicleId}
                          </span>
                          <span className="mx-1.5 text-slate-300">·</span>
                          <span
                            className={`text-[11px] font-semibold ${
                              isOpen ? 'text-rose-700' : 'text-emerald-700'
                            }`}
                          >
                            {isOpen ? `${esc.priority} Violation` : 'Resolved'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setInspectingEscalation(esc)}
                          className="text-[11px] font-semibold text-slate-700 hover:text-slate-900 underline whitespace-nowrap shrink-0"
                        >
                          Inspect Dossier
                        </button>
                      </div>

                      <div className="text-[11px] text-slate-700 space-y-1">
                        {esc.rootCauses.map((c, idx) => (
                          <div key={`${c.code}-${idx}`} className="flex items-start gap-1.5">
                            <span className="text-rose-600 font-bold" aria-hidden="true">
                              ·
                            </span>
                            <span>{c.description}</span>
                          </div>
                        ))}
                      </div>

                      {isOpen ? (
                        <div className="grid grid-cols-3 gap-1.5 pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              handleResolveTicket(esc, 'DYNAMIC_WEATHER_BYPASS')
                            }
                            disabled={loadingAction}
                            className="px-2 py-1.5 text-[11px] font-medium bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded transition-colors text-center whitespace-nowrap"
                          >
                            Bypass
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleResolveTicket(esc, 'AUTHORIZE_3PL_SWAP')
                            }
                            disabled={loadingAction}
                            className="px-2 py-1.5 text-[11px] font-medium bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded transition-colors text-center whitespace-nowrap"
                          >
                            3PL Swap
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleResolveTicket(esc, 'EMERGENCY_DISPATCH')
                            }
                            disabled={loadingAction}
                            className="px-2 py-1.5 text-[11px] font-semibold bg-rose-600 hover:bg-rose-700 text-white rounded transition-colors text-center whitespace-nowrap"
                          >
                            Emergency
                          </button>
                        </div>
                      ) : (
                        <div className="text-[11px] text-slate-600 pt-1 border-t border-slate-200">
                          {esc.resolution?.action} · {esc.resolution?.supervisor}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>

        {/* Immutable Autonomous Audit Trail */}
        <section
          id="audit-trail"
          className="bg-white rounded-xl border border-slate-200 p-5 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Activity className="w-4 h-4 text-slate-600" />
                <span>Immutable Autonomous Audit Trail</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Append-only verifiable trace of autonomous adjustments, barrier freezes, and supervisor overrides
              </p>
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start sm:self-auto">
              {(
                [
                  ['ALL', 'All'],
                  ['AUTONOMOUS_FREEZE', 'Freezes'],
                  ['AUTONOMOUS_OPTIMIZATION', 'Autonomous'],
                  ['SUPERVISOR_RESOLUTION', 'Overrides'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setAuditFilter(key)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    auditFilter === key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {filteredAuditLogs.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                No audit entries recorded for this filter.
              </p>
            ) : (
              filteredAuditLogs.map((log) => {
                const isViolation = log.type === 'AUTONOMOUS_FREEZE';
                const isResolution = log.type === 'SUPERVISOR_RESOLUTION';
                return (
                  <div
                    key={log.id}
                    className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`font-semibold ${
                          isViolation
                            ? 'text-rose-700'
                            : isResolution
                            ? 'text-sky-700'
                            : 'text-emerald-700'
                        }`}
                      >
                        {log.type}
                      </span>
                      {log.vehicleId && (
                        <>
                          <span className="text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-mono font-medium text-slate-800">
                            {log.vehicleId}
                          </span>
                        </>
                      )}
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-slate-600">
                        {log.action ||
                          (log.reasons ? `Barriers: ${log.reasons.join(', ')}` : 'Recorded')}
                      </span>
                    </div>

                    <div className="text-[11px] text-slate-500 font-mono tabular-nums whitespace-nowrap">
                      <span>{log.actor || log.supervisor || 'System Engine'}</span>
                      <span className="mx-1.5 text-slate-300">·</span>
                      <span>{formatTimestamp(log.timestamp)}</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Architectural Verification & Security Checklist */}
        <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100">
            <h2 className="text-sm font-bold text-slate-900">
              Architectural Verification & Security Checklist
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Deterministic safety barriers and Firestore zero-trust isolation guarantees
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Component</th>
                  <th className="px-4 py-2.5 font-semibold">Invariant / Requirement</th>
                  <th className="px-4 py-2.5 font-semibold">Verification Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ARCHITECTURE_CHECKLIST.map((row) => (
                  <tr key={row.component} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                      {row.component}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{row.invariant}</td>
                    <td className="px-4 py-2.5 font-medium text-emerald-700 whitespace-nowrap">
                      {row.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      <EscalationModal
        escalation={inspectingEscalation}
        loading={loadingAction}
        onClose={() => setInspectingEscalation(null)}
        onResolve={handleResolveTicket}
      />
    </div>
  );
}
