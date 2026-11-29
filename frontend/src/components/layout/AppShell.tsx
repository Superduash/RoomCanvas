import { Outlet, useLocation, Navigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../../auth/AuthProvider';
import { TopNav } from './TopNav';
import { Footer } from './Footer';
import { CommandPalette } from '../command/CommandPalette';
import { ShortcutSheet } from '../command/ShortcutSheet';
import { ScrollToTop } from '../../router/ScrollToTop';
import { AuthModal } from '../auth/AuthModal';
import { VerificationBanner } from '../auth/VerificationBanner';
import { OnboardingTour } from '../tour/OnboardingTour';

export function AppShell() {
  const location = useLocation();
  const { isLoading, isSyncing, isAuthenticated, profile, syncError } = useAuth();

  // Block ALL rendering while Firebase is initializing or backend is syncing.
  // We only block for isSyncing if we don't have a profile yet (initial load).
  if (isLoading || (isSyncing && !profile && !syncError)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-bg">
        <Loader2 size={32} className="animate-spin text-accent" />
      </div>
    );
  }

  // Authenticated users who haven't completed onboarding always go to /setup.
  // Preserve the original "from" location so onboarding can redirect back to it.
  if (isAuthenticated && profile && !profile.profile_completed && location.pathname !== '/setup') {
    return <Navigate to="/setup" state={{ from: location }} replace />;
  }

  // Authenticated users who have completed onboarding shouldn't be on auth pages.
  if (isAuthenticated && profile && profile.profile_completed && (location.pathname === '/signin' || location.pathname === '/signup')) {
    const from = location.state?.from?.pathname || '/upload';
    return <Navigate to={from} replace />;
  }

  return (
    <div className="min-h-screen flex flex-col bg-bg">
      {/* Skip to main content */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-lg focus:bg-accent focus:px-4 focus:py-2.5 focus:text-sm focus:font-medium focus:text-white focus:shadow-lg"
      >
        Skip to main content
      </a>

      <ScrollToTop />
      <TopNav />
      <VerificationBanner />

      <main id="main-content" className="flex-1 flex flex-col relative" tabIndex={-1}>
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.12, ease: 'easeOut' }}
          className="flex-1 flex flex-col w-full"
        >
          <Outlet />
        </motion.div>
      </main>

      <Footer />
      <CommandPalette />
      <ShortcutSheet />
      <AuthModal />
      <OnboardingTour />
    </div>
  );
}
