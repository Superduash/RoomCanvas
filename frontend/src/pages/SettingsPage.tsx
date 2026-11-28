import { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { useTheme } from '../hooks/useTheme';
import { api } from '../api/client';
import { type User } from '../api/types';
import { Toggle } from '../components/primitives/Toggle';
import { Button } from '../components/primitives/Button';
import { Badge } from '../components/primitives/Badge';
import { SecuritySection } from '../components/settings/SecuritySection';
import { ApiKeysSection } from '../components/settings/ApiKeysSection';
import { toast } from '../lib/toast';
import { getFriendlyApiError } from '../utils/errors';
import {
  getArAutoPromptEnabled,
  setArAutoPromptEnabled,
  queryCameraPermission,
  requestCameraPermission,
  type CameraPermissionState,
} from '../lib/permissions';
import { Camera, Sparkles } from 'lucide-react';
import { triggerTour } from '../components/tour/OnboardingTour';
import { cn } from '../lib/utils';

export function SettingsPage() {
  const { profile, setProfile } = useAuth();
  const location = useLocation();
  
  const { themePreference: theme, setTheme } = useTheme();
  const [notifications, setNotifications] = useState(true);
  const [arAutoPrompt, setArAutoPrompt] = useState(() => getArAutoPromptEnabled());
  const [cameraPerm, setCameraPerm] = useState<CameraPermissionState>('unknown');
  const [requestingCam, setRequestingCam] = useState(false);

  useEffect(() => {
    queryCameraPermission().then(setCameraPerm);
  }, []);

  const handleToggleArAutoPrompt = (val: boolean) => {
    setArAutoPrompt(val);
    setArAutoPromptEnabled(val);
    toast.success(val ? 'Camera permission will be requested automatically on AR open.' : 'Auto-request disabled.');
  };

  const handleRequestCamera = async () => {
    setRequestingCam(true);
    try {
      const res = await requestCameraPermission();
      setCameraPerm(res.state);
      if (res.state === 'granted') {
        toast.success('Camera permission granted.');
      } else {
        toast.error(res.error || 'Camera permission was not granted.');
      }
    } finally {
      setRequestingCam(false);
    }
  };

  useEffect(() => {
    if (profile) {
      setTheme((profile.theme_preference as any) || 'system');
      setNotifications(profile.email_notifications);
    }
  }, [profile]);

  useEffect(() => {
    if (location.hash === '#api-keys') {
      const el = document.getElementById('api-keys');
      if (el) {
        setTimeout(() => {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 100); // small delay to ensure DOM is fully rendered
      }
    }
  }, [location.hash, profile]);

  const handleSave = async (updates: Partial<User>) => {
    try {
      const updatedUser = await api.patch<User>('/auth/me/settings', updates);
      setProfile(updatedUser);
      toast.success('Settings updated.');
    } catch (err: any) {
      toast.error(getFriendlyApiError(err, 'Failed to update settings.'));
      // Revert optimism
      if (profile) {
        setTheme((profile.theme_preference as any) || 'system');
        setNotifications(profile.email_notifications);
      }
    }
  };

  const updateTheme = (t: string) => {
     setTheme(t as any);
     handleSave({ theme_preference: t });
  };
  
  const updateNotifications = (val: boolean) => {
     setNotifications(val);
     handleSave({ email_notifications: val });
  };

  if (!profile) return null;

  return (
    <div className="mx-auto max-w-[800px] px-6 py-12 page-enter">
      <div className="mb-10">
        <h1 className="text-3xl font-semibold tracking-tight text-text-primary mb-2">Settings</h1>
        <p className="text-[15px] text-text-secondary">Customize your RoomCanvas experience.</p>
      </div>
      
      <div className="flex flex-col gap-10">
        
        {/* Section 1: Appearance */}
        <section className="flex flex-col md:flex-row gap-8 items-start border-b border-border pb-10">
          <div className="w-full md:w-1/3">
            <h3 className="text-[15px] font-semibold text-text-primary mb-1">Appearance</h3>
            <p className="text-sm text-text-secondary">Changes apply immediately.</p>
          </div>
          <div className="w-full md:w-2/3">
             <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {/* Light */}
                <button 
                  onClick={() => updateTheme('light')}
                  className={cn("relative flex flex-col items-center gap-3 p-4 rounded-xl border transition-all text-left w-full", theme === 'light' ? 'border-accent bg-accent/5 ring-1 ring-accent/20' : 'border-border bg-surface hover:border-border-strong')}
                >
                   <div className="w-full h-20 rounded-md bg-[#F8F6F3] border border-[#E8E3DC] flex flex-col gap-1.5 p-2.5 overflow-hidden shadow-sm">
                     <div className="w-full h-2.5 rounded-sm bg-[#E8E3DC]" />
                     <div className="w-2/3 h-2.5 rounded-sm bg-[#B76E4D]/20" />
                   </div>
                   <span className="text-sm font-medium text-text-primary w-full text-center">Light</span>
                </button>

                {/* Dark */}
                <button 
                  onClick={() => updateTheme('dark')}
                  className={cn("relative flex flex-col items-center gap-3 p-4 rounded-xl border transition-all text-left w-full", theme === 'dark' ? 'border-accent bg-accent/5 ring-1 ring-accent/20' : 'border-border bg-surface hover:border-border-strong')}
                >
                   <div className="w-full h-20 rounded-md bg-[#0E0C0A] border border-[#252018] flex flex-col gap-1.5 p-2.5 overflow-hidden shadow-sm">
                     <div className="w-full h-2.5 rounded-sm bg-[#252018]" />
                     <div className="w-2/3 h-2.5 rounded-sm bg-[#C87E5C]/20" />
                   </div>
                   <span className="text-sm font-medium text-text-primary w-full text-center">Dark</span>
                </button>

                {/* System */}
                <button 
                  onClick={() => updateTheme('system')}
                  className={cn("relative flex flex-col items-center gap-3 p-4 rounded-xl border transition-all text-left w-full", theme === 'system' ? 'border-accent bg-accent/5 ring-1 ring-accent/20' : 'border-border bg-surface hover:border-border-strong')}
                >
                   <div className="w-full h-20 rounded-md flex overflow-hidden border border-border shadow-sm">
                      <div className="flex-1 bg-[#F8F6F3] p-2 flex flex-col gap-1.5 border-r border-[#E8E3DC]">
                         <div className="w-full h-1.5 rounded-sm bg-[#E8E3DC]" />
                      </div>
                      <div className="flex-1 bg-[#0E0C0A] p-2 flex flex-col gap-1.5">
                         <div className="w-full h-1.5 rounded-sm bg-[#252018]" />
                      </div>
                   </div>
                   <span className="text-sm font-medium text-text-primary w-full text-center">System default</span>
                </button>
             </div>
          </div>
        </section>

        {/* Section 2: Notifications */}
        <section className="flex flex-col md:flex-row gap-8 items-start border-b border-border pb-10">
          <div className="w-full md:w-1/3">
            <h3 className="text-[15px] font-semibold text-text-primary mb-1">Notifications</h3>
            <p className="text-sm text-text-secondary">Manage how we contact you.</p>
          </div>
          <div className="w-full md:w-2/3">
             <div className="p-5 rounded-xl border border-border bg-surface">
               <Toggle
                 checked={notifications}
                 onChange={updateNotifications}
                 label="Email notifications"
                 description="Receive updates on feature releases and generated designs."
               />
             </div>
          </div>
        </section>

        {/* Section 3: Camera & AR Permissions */}
        <section id="ar-permissions" className="flex flex-col md:flex-row gap-8 items-start border-b border-border pb-10 scroll-mt-24">
          <div className="w-full md:w-1/3">
            <h3 className="text-[15px] font-semibold text-text-primary mb-1">Camera &amp; AR Permissions</h3>
            <p className="text-sm text-text-secondary">
              Control camera access for Live AR Measurement or re-request permissions if blocked by mistake.
            </p>
          </div>
          <div className="w-full md:w-2/3">
            <div className="p-5 rounded-xl border border-border bg-surface space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-border">
                <div>
                  <div className="text-sm font-medium text-text-primary mb-1">Browser Camera Status</div>
                  <p className="text-xs text-text-secondary">
                    {cameraPerm === 'granted'
                      ? 'Camera access is allowed for Live AR Measurement.'
                      : cameraPerm === 'denied'
                      ? 'Camera access is blocked. Tap Request Permission or unlock it in your browser site settings.'
                      : 'Camera permission has not been granted yet.'}
                  </p>
                </div>
                <Badge
                  variant={cameraPerm === 'granted' ? 'success' : cameraPerm === 'denied' ? 'danger' : 'outline'}
                  dot
                >
                  {cameraPerm === 'granted'
                    ? 'Allowed'
                    : cameraPerm === 'denied'
                    ? 'Blocked'
                    : cameraPerm === 'unsupported'
                    ? 'Unavailable'
                    : 'Not Set'}
                </Badge>
              </div>

              <Toggle
                checked={arAutoPrompt}
                onChange={handleToggleArAutoPrompt}
                label="Ask for camera permission when opening AR"
                description="Automatically prompt for camera access when launching Live AR Measure."
              />

              <div className="pt-2 flex flex-wrap items-center gap-3">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handleRequestCamera}
                  loading={requestingCam}
                  icon={<Camera className="h-4 w-4" />}
                >
                  Request Camera Permission
                </Button>
                {cameraPerm === 'denied' && (
                  <span className="text-xs text-text-tertiary">
                    If the prompt doesn&apos;t appear, tap the lock/site-settings icon in your browser&apos;s address bar and set Camera to Allow.
                  </span>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Section 4: Security */}
        <section className="flex flex-col md:flex-row gap-8 items-start border-b border-border pb-10">
          <div className="w-full md:w-1/3">
            <h3 className="text-[15px] font-semibold text-text-primary mb-1">Security & Access</h3>
            <p className="text-sm text-text-secondary">Manage your password and connected accounts.</p>
          </div>
          <div className="w-full md:w-2/3">
             <SecuritySection />
          </div>
        </section>

        {/* Section 5: API Keys */}
        <section id="api-keys" className="flex flex-col md:flex-row gap-8 items-start border-b border-border pb-10 scroll-mt-24">
          <div className="w-full md:w-1/3">
            <h3 className="text-[15px] font-semibold text-text-primary mb-1">Bring Your Own Key</h3>
            <p className="text-sm text-text-secondary">Provide your own API keys for Groq, Gemini, or Replicate to customize models and bypass platform limits.</p>
          </div>
          <div className="w-full md:w-2/3">
             <ApiKeysSection />
          </div>
        </section>

        {/* Section 6: Product Tour & Guides */}
        <section className="flex flex-col md:flex-row gap-8 items-start pb-6">
          <div className="w-full md:w-1/3">
            <h3 className="text-[15px] font-semibold text-text-primary mb-1">Interactive Guide</h3>
            <p className="text-sm text-text-secondary">Walk through RoomCanvas features, room photography tips, and design controls.</p>
          </div>
          <div className="w-full md:w-2/3">
            <div className="p-5 rounded-xl border border-border bg-surface flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-text-primary mb-1">Onboarding Tour</div>
                <p className="text-xs text-text-secondary">Review the step-by-step product walkthrough and photography tips.</p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => triggerTour()}
                icon={<Sparkles className="h-4 w-4 text-accent" />}
              >
                Start Product Tour
              </Button>
            </div>
          </div>
        </section>

      </div>



    </div>
  );
}
