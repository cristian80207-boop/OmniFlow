import { useEffect, useState } from 'react';
import { X, ShieldAlert, CheckCircle2 } from 'lucide-react';
import type { EscalationRecord, ResolutionActionType } from '../types/dispatch';

interface EscalationModalProps {
  escalation: EscalationRecord | null;
  loading: boolean;
  onClose: () => void;
  onResolve: (
    escalation: EscalationRecord,
    action: ResolutionActionType,
    notes: string
  ) => Promise<void>;
}

export function EscalationModal({
  escalation,
  loading,
  onClose,
  onResolve,
}: EscalationModalProps) {
  const [notes, setNotes] = useState('');

  useEffect(() => {
    setNotes('');
  }, [escalation?.id]);

  useEffect(() => {
    if (!escalation) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [escalation, onClose]);

  if (!escalation) return null;

  const snap = escalation.telemetrySnapshot;
  const isOpen = escalation.status === 'OPEN';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dossier-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5">
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <p className="text-xs font-medium text-slate-500">
              Incident Dossier #{escalation.id.slice(0, 8)} · {escalation.priority} Priority
            </p>
            <h2
              id="dossier-modal-title"
              className="text-lg font-bold text-slate-900 mt-0.5 flex items-center gap-2"
            >
              {isOpen ? (
                <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0" />
              ) : (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              )}
              <span>Vehicle {escalation.vehicleId} Escalation Review</span>
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dossier modal"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Root Cause Violations */}
        <div className="space-y-2">
          <h3 className="text-xs font-semibold text-slate-700">
            Deterministic Barrier Violations
          </h3>
          <div className="divide-y divide-rose-100 border border-rose-200 bg-rose-50/40 rounded-lg">
            {escalation.rootCauses.map((cause, idx) => (
              <div key={`${cause.code}-${idx}`} className="p-3 text-xs space-y-0.5">
                <div className="font-mono font-semibold text-rose-800">
                  {cause.code} · {cause.barrier || 'Guardrail'}
                </div>
                <p className="text-rose-900">{cause.description}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Telemetry Snapshot */}
        <div className="space-y-2">
          <h3 className="text-xs font-semibold text-slate-700">
            Frozen Telemetry Snapshot
          </h3>
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-lg text-xs tabular-nums">
            <div>
              <dt className="text-slate-500">Speed</dt>
              <dd className="font-mono font-semibold text-slate-900 mt-0.5">{snap.speed} mph</dd>
            </div>
            <div>
              <dt className="text-slate-500">HOS Remaining</dt>
              <dd className="font-mono font-semibold text-slate-900 mt-0.5">
                {Math.floor(snap.hosRemainingMinutes / 60)}h {snap.hosRemainingMinutes % 60}m
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Axle Weight</dt>
              <dd className="font-mono font-semibold text-slate-900 mt-0.5">
                {snap.axleWeightLbs.toLocaleString()} lbs
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Confidence</dt>
              <dd className="font-mono font-semibold text-slate-900 mt-0.5">
                {(snap.routeConfidence * 100).toFixed(1)}%
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Predicted Delay</dt>
              <dd className="font-mono font-semibold text-slate-900 mt-0.5">
                +{snap.predictedDelayMinutes}m
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Account Tier</dt>
              <dd className="font-medium text-slate-900 mt-0.5">
                {snap.vipAccount ? 'VIP SLA' : 'Standard'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Cargo Flag</dt>
              <dd className="font-medium text-slate-900 mt-0.5">
                {snap.hazmat ? 'Hazmat Regulated' : 'General Freight'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Location</dt>
              <dd className="font-medium text-slate-900 mt-0.5">
                {snap.currentLocation?.city || 'En Route'}
              </dd>
            </div>
          </dl>
        </div>

        {/* Supervisor Resolution */}
        {isOpen ? (
          <div className="space-y-3 pt-2 border-t border-slate-200">
            <div>
              <label
                htmlFor="supervisor-notes"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Supervisor Override Notes (Appended to Immutable Audit Log)
              </label>
              <textarea
                id="supervisor-notes"
                rows={2}
                maxLength={500}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Document compliance check, driver contact, or corridor authorization..."
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => onResolve(escalation, 'DYNAMIC_WEATHER_BYPASS', notes)}
                className="px-4 py-2 text-xs font-medium bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Approve Bypass
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => onResolve(escalation, 'AUTHORIZE_3PL_SWAP', notes)}
                className="px-4 py-2 text-xs font-medium bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Authorize 3PL Swap
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => onResolve(escalation, 'EMERGENCY_DISPATCH', notes)}
                className="px-4 py-2 text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Emergency Dispatch
              </button>
            </div>
          </div>
        ) : (
          <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs space-y-1">
            <div className="font-semibold text-emerald-900">
              Resolved via {escalation.resolution?.action}
            </div>
            <div className="text-emerald-800">
              Supervisor: {escalation.resolution?.supervisor}
            </div>
            {escalation.resolution?.notes && (
              <p className="text-emerald-900 pt-1">{escalation.resolution.notes}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
