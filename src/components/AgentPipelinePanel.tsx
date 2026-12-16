import { CheckCircle2, ShieldAlert, ArrowRight, GitBranch } from 'lucide-react';
import type { PipelineTrace, VehicleRecord } from '../types/dispatch';

interface AgentPipelinePanelProps {
  selectedVehicle: VehicleRecord | undefined;
  lastTrace: PipelineTrace | null;
}

const GUARDRAIL_RULES = [
  { id: 'SOS', label: 'Safety SOS Beacon', rule: 'sosTriggered == false' },
  { id: 'HOS', label: 'DOT HOS Margin', rule: 'hosRemaining >= 45m' },
  { id: 'AXLE', label: 'Gross Axle Weight', rule: 'axleWeight <= 80,000 lbs' },
  { id: 'CONF', label: 'Model Confidence Gate', rule: 'routeConfidence >= 85%' },
  { id: 'SLA', label: 'Delay Tolerance', rule: '<15m Std / <=30m VIP' },
];

export function AgentPipelinePanel({
  selectedVehicle,
  lastTrace,
}: AgentPipelinePanelProps) {
  const tel = selectedVehicle?.lastTelemetry;
  const isFrozen = selectedVehicle?.dispatchStatus === 'FROZEN_ESCALATED';

  const ruleStatuses = [
    !tel?.sosTriggered,
    (tel?.hosRemainingMinutes ?? 600) >= 45,
    (tel?.axleWeightLbs ?? 34000) <= 80000,
    (tel?.routeConfidence ?? 0.95) >= 0.85,
    tel?.vipAccount
      ? (tel?.predictedDelayMinutes ?? 0) <= 30
      : (tel?.predictedDelayMinutes ?? 0) < 15,
  ];

  return (
    <section
      id="pipeline"
      className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-slate-600" />
            <span>Multi-Agent Guardrail Pipeline</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Three-stage deterministic verification gating autonomous execution vs. human escalation
          </p>
        </div>
        {selectedVehicle && (
          <div className="text-xs text-slate-600 font-mono tabular-nums">
            <span>Inspecting {selectedVehicle.vehicleId}</span>
            <span className="mx-1.5 text-slate-300">·</span>
            <span>{selectedVehicle.origin} → {selectedVehicle.destination}</span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
        {/* Stage 1: Telemetry Ingestion */}
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg flex flex-col justify-between space-y-3">
          <div className="space-y-1">
            <p className="text-xs font-medium text-slate-500">01. Autonomous Ingestion</p>
            <h3 className="text-sm font-semibold text-slate-900">Telemetry Snapshot</h3>
          </div>
          {tel ? (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs tabular-nums">
              <div>
                <dt className="text-slate-500">Speed</dt>
                <dd className="font-mono font-medium text-slate-900">{tel.speed} mph</dd>
              </div>
              <div>
                <dt className="text-slate-500">HOS Left</dt>
                <dd className="font-mono font-medium text-slate-900">
                  {Math.floor(tel.hosRemainingMinutes / 60)}h {tel.hosRemainingMinutes % 60}m
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Axle Weight</dt>
                <dd className="font-mono font-medium text-slate-900">
                  {tel.axleWeightLbs.toLocaleString()} lbs
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Confidence</dt>
                <dd className="font-mono font-medium text-slate-900">
                  {(tel.routeConfidence * 100).toFixed(0)}%
                </dd>
              </div>
            </dl>
          ) : (
            <p className="text-xs text-slate-500">Select or seed a vehicle to inspect telemetry.</p>
          )}
        </div>

        {/* Stage 2: Deterministic Safety & Confidence Gate */}
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg flex flex-col justify-between space-y-3">
          <div className="space-y-1">
            <p className="text-xs font-medium text-slate-500">02. Deterministic Safety Gate</p>
            <h3 className="text-sm font-semibold text-slate-900">Zero-Trust Barrier Checks</h3>
          </div>
          <ul className="space-y-1.5 text-xs">
            {GUARDRAIL_RULES.map((item, idx) => {
              const passed = ruleStatuses[idx];
              return (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-2"
                >
                  <span className="text-slate-700">{item.label}</span>
                  <span
                    className={`font-mono text-[11px] font-medium ${
                      passed ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {passed ? 'PASS' : 'BREACH'} · {item.rule}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Stage 3: Branch Execution */}
        <div
          className={`p-4 border rounded-lg flex flex-col justify-between space-y-3 ${
            isFrozen
              ? 'bg-rose-50/60 border-rose-200'
              : 'bg-emerald-50/50 border-emerald-200'
          }`}
        >
          <div className="space-y-1">
            <p className="text-xs font-medium text-slate-500">03. Dispatch Branch Outcome</p>
            <div className="flex items-center gap-2">
              {isFrozen ? (
                <ShieldAlert className="w-4 h-4 text-rose-700 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              )}
              <h3 className="text-sm font-semibold text-slate-900">
                {isFrozen ? 'Branch A: Frozen & Escalated' : 'Branch B: Autonomous Optimized'}
              </h3>
            </div>
          </div>

          {lastTrace && lastTrace.vehicleId === selectedVehicle?.vehicleId ? (
            <div className="space-y-1.5 text-xs">
              <div className="flex items-center gap-1.5 font-mono text-slate-700">
                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {lastTrace.status === 'FROZEN_ESCALATED'
                    ? `Escalation #${lastTrace.escalationId?.slice(0, 6)} opened`
                    : lastTrace.autonomousAction}
                </span>
              </div>
              <p className="text-slate-600">
                Last evaluated at {lastTrace.executedAt} · Delay +{lastTrace.delayMinutes}m
              </p>
            </div>
          ) : (
            <p className="text-xs text-slate-600 leading-relaxed">
              {isFrozen
                ? 'Autonomous mutations suspended until a supervisor resolves the active dossier.'
                : 'Vehicle operating within all DOT, safety, confidence, and SLA thresholds.'}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
