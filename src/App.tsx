import { useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleProvider } from './firebase';
import { ensureTenantWorkspace } from './engine/dispatchEngine';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthGate } from './components/AuthGate';
import { SupervisorConsole } from './components/SupervisorConsole';

function DispatchRoot() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        try {
          const resolvedTenantId = await ensureTenantWorkspace(currentUser);
          setTenantId(resolvedTenantId);
          setAuthError(null);
        } catch (err) {
          setAuthError(
            err instanceof Error
              ? err.message
              : 'Unable to initialize tenant workspace.'
          );
          setTenantId(null);
        }
      } else {
        setTenantId(null);
      }
      setAuthReady(true);
    });

    return () => unsubscribe();
  }, []);

  const handleSignIn = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Google authentication failed.'
      );
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-xs font-medium text-slate-600">
          Initializing OmniFlow dispatch session...
        </div>
      </div>
    );
  }

  if (!user || !tenantId) {
    return (
      <AuthGate
        onSignIn={handleSignIn}
        loading={authLoading}
        error={authError}
      />
    );
  }

  return (
    <SupervisorConsole
      user={user}
      tenantId={tenantId}
      onSignOut={handleSignOut}
    />
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <DispatchRoot />
    </ErrorBoundary>
  );
}
