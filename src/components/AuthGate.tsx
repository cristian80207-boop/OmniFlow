import { ShieldCheck, ArrowRight, Lock, Route, FileCheck2 } from 'lucide-react';

interface AuthGateProps {
  onSignIn: () => void;
  loading: boolean;
  error: string | null;
}

export function AuthGate({ onSignIn, loading, error }: AuthGateProps) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <header className="bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between gap-8">
        <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          OmniFlow Dispatch
        </span>
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          <span className="whitespace-nowrap shrink-0">Safety Barriers</span>
          <span className="whitespace-nowrap shrink-0">Multi-Tenant Rules</span>
          <span className="whitespace-nowrap shrink-0">Audit Trail</span>
        </nav>
        <button
          type="button"
          onClick={onSignIn}
          disabled={loading}
          className="px-4 py-2 text-xs font-semibold bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          {loading ? 'Signing in...' : 'Sign In'}
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="max-w-3xl w-full grid grid-cols-1 md:grid-cols-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="md:col-span-3 p-8 space-y-6">
            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-500">
                Level-4 Autonomous Fleet Oversight · Multi-Tenant Control
              </p>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 text-balance">
                Supervisory Dispatch Control with Deterministic Safety Barriers
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                Monitor live fleet telemetry, validate autonomous route adaptations, and intervene when safety, DOT Hours-of-Service, gross weight, or VIP SLA barriers freeze execution.
              </p>
            </div>

            {error && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
                {error}
              </div>
            )}

            <button
              type="button"
              onClick={onSignIn}
              disabled={loading}
              className="inline-flex items-center gap-2.5 px-5 py-2.5 text-sm font-semibold bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <span>{loading ? 'Authenticating...' : 'Continue with Google'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="md:col-span-2 bg-slate-900 text-slate-100 p-8 flex flex-col justify-between space-y-6">
            <div className="space-y-5">
              <div className="flex items-start gap-3">
                <ShieldCheck className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                <div>
                  <h2 className="text-xs font-semibold text-white">Deterministic Freeze Gates</h2>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                    SOS beacons, HOS below 45m, overweight axles, and confidence below 85% halt autonomy automatically.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Lock className="w-4 h-4 text-sky-400 mt-0.5 shrink-0" />
                <div>
                  <h2 className="text-xs font-semibold text-white">Zero-Trust Tenant Isolation</h2>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                    Firestore security rules enforce verified email identity and strict tenant-scoped access.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Route className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
                <div>
                  <h2 className="text-xs font-semibold text-white">Immutable Audit Log</h2>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                    Every autonomous correction and supervisor override is appended with server timestamps.
                  </p>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-800 flex items-center gap-2 text-xs text-slate-400">
              <FileCheck2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>Verified Google Auth required for workspace access</span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
