import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { api } from '../api/client';
import { type User } from '../api/types';
import { useUserStats, useUserPreferences, useUpdateUserPreferences } from '../api/queries';
import { Button } from '../components/primitives/Button';
import { Input } from '../components/primitives/Input';
import { ImageCropModal } from '../components/profile-setup/ImageCropModal';
import { useDropzone } from 'react-dropzone';
import { toast } from '../lib/toast';
import { getFriendlyApiError } from '../utils/errors';
import { formatStyleName } from '../utils/formatters';
import { Upload } from 'lucide-react';
import { cn } from '../lib/utils';
import { format } from 'date-fns';

function InitialsAvatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' | 'lg' }) {
  const initials = name.split(' ').filter(Boolean).map(w => w[0]).join('').toUpperCase().slice(0, 2);
  const sizes = { sm: 'h-8 w-8 text-xs', md: 'h-16 w-16 text-lg', lg: 'h-24 w-24 text-2xl' };
  return (
    <div className={cn(
      'rounded-full flex items-center justify-center font-bold text-white select-none flex-shrink-0',
      'bg-gradient-to-br from-accent to-accent-hover',
      sizes[size]
    )}>
      {initials || '?'}
    </div>
  );
}

const UNIT_OPTIONS = [
  { value: 'imperial', label: 'Feet (ft)' },
  { value: 'metric', label: 'Meters (m)' },
] as const;

const CURRENCY_OPTIONS = ['INR', 'USD', 'EUR', 'GBP'] as const;
const BUDGET_OPTIONS = ['Budget', 'Mid', 'Premium'] as const;
const LIGHTING_OPTIONS = ['Warm', 'Cool', 'Natural'] as const;

export function ProfilePage() {
  const { profile, setProfile } = useAuth();
  const { data: stats } = useUserStats(!!profile);
  const { data: prefs } = useUserPreferences(!!profile);
  const updatePrefs = useUpdateUserPreferences();

  const [displayName, setDisplayName] = useState('');
  const [loading, setLoading] = useState(false);

  // Avatar state
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [cropModalOpen, setCropModalOpen] = useState(false);
  const [imageToCrop, setImageToCrop] = useState<string | null>(null);

  // Design Defaults state
  const [units, setUnits] = useState<'imperial' | 'metric'>('imperial');
  const [currency, setCurrency] = useState<string>('USD');
  const [defaultBudget, setDefaultBudget] = useState<'Budget' | 'Mid' | 'Premium'>('Mid');
  const [defaultLighting, setDefaultLighting] = useState<'Warm' | 'Cool' | 'Natural'>('Warm');

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.display_name || '');
      setAvatarPreview(profile.photo_url || null);
    }
  }, [profile]);

  useEffect(() => {
    if (prefs) {
      setUnits(prefs.units === 'metric' ? 'metric' : 'imperial');
      setCurrency(prefs.currency || 'USD');
      setDefaultBudget(prefs.default_budget || 'Mid');
      setDefaultLighting(prefs.default_lighting || 'Warm');
    }
  }, [prefs]);

  const handleSavePersonalInfo = async () => {
    setLoading(true);
    try {
      const updatedUser = await api.patch<User>('/auth/me', {
        display_name: displayName.trim(),
      });
      setProfile(updatedUser);
      toast.success('Profile updated successfully.');
    } catch (err: any) {
      toast.error(getFriendlyApiError(err, 'Failed to update profile.'));
    } finally {
      setLoading(false);
    }
  };

  const handleSaveDefaults = async () => {
    try {
      await updatePrefs.mutateAsync({
        units,
        currency,
        default_budget: defaultBudget,
        default_lighting: defaultLighting,
      });
      toast.success('Design defaults saved.');
    } catch (err: any) {
      toast.error(getFriendlyApiError(err, 'Failed to save design defaults.'));
    }
  };

  const onDrop = useCallback((acceptedFiles: File[]) => {
    if (acceptedFiles.length === 0) return;
    const file = acceptedFiles[0];
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Image must be less than 5MB');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setImageToCrop(reader.result as string);
      setCropModalOpen(true);
    };
    reader.readAsDataURL(file);
  }, []);

  const { getRootProps, getInputProps } = useDropzone({
    onDrop,
    accept: { 'image/*': ['.png', '.jpg', '.jpeg', '.webp'] },
    maxFiles: 1,
  });

  const handleCropComplete = async (croppedBlob: Blob) => {
    setCropModalOpen(false);
    const optimisticUrl = URL.createObjectURL(croppedBlob);
    setAvatarPreview(optimisticUrl);

    try {
      const formData = new FormData();
      formData.append('image', croppedBlob, 'avatar.jpg');
      const updatedUser = await api.postForm<User>('/auth/avatar', formData);
      setProfile(updatedUser);
      setAvatarPreview(updatedUser.photo_url);
      toast.success('Photo updated successfully');
    } catch (err: any) {
      setAvatarPreview(profile?.photo_url || null);
      toast.error(getFriendlyApiError(err, 'Failed to upload photo.'));
    }
  };

  const hasNameChanges = displayName.trim() !== (profile?.display_name || '');
  const hasDefaultsChanges = !!prefs && (
    units !== (prefs.units || 'imperial') ||
    currency !== (prefs.currency || 'USD') ||
    defaultBudget !== (prefs.default_budget || 'Mid') ||
    defaultLighting !== (prefs.default_lighting || 'Warm')
  );

  if (!profile) return null;

  return (
    <div className="mx-auto max-w-[800px] px-6 py-12 page-enter">
      <div className="mb-10">
        <h1 className="text-3xl font-semibold text-text-primary tracking-tight mb-2">Design Studio Profile</h1>
        <p className="text-[15px] text-text-secondary">Manage your personal info, design statistics, and studio defaults.</p>
      </div>

      <div className="flex flex-col gap-10">

        {/* Section 1: Personal Information */}
        <section className="flex flex-col md:flex-row gap-8 items-start border-b border-border pb-10">
          <div className="w-full md:w-1/3">
            <h3 className="text-[15px] font-semibold text-text-primary mb-1">Personal Information</h3>
            <p className="text-sm text-text-secondary">Your avatar, display name, and account email.</p>
          </div>
          <div className="w-full md:w-2/3 flex flex-col gap-6">
            <div className="flex items-center gap-6">
              <div className="relative group rounded-full overflow-hidden w-20 h-20 border border-border shrink-0">
                {avatarPreview ? (
                  <img src={avatarPreview} alt="Avatar" className="w-full h-full object-cover" />
                ) : (
                  <InitialsAvatar name={displayName || profile.email || 'U'} size="lg" />
                )}
                <div
                  {...getRootProps()}
                  className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center cursor-pointer"
                >
                  <input {...getInputProps()} />
                  <Upload className="w-4 h-4 text-white mb-0.5" />
                  <span className="text-[10px] font-medium text-white">Change</span>
                </div>
              </div>

              <div className="flex flex-col gap-2.5">
                <Button variant="secondary" size="sm">
                  <div {...getRootProps()} className="flex items-center">
                    <input {...getInputProps()} />
                    Upload new photo
                  </div>
                </Button>
                {avatarPreview && (
                  <button
                    onClick={async () => {
                      try {
                        const updatedUser = await api.patch<User>('/auth/me', { photo_url: null });
                        setProfile(updatedUser);
                        setAvatarPreview(null);
                        toast.success('Photo removed');
                      } catch (err: any) {
                        toast.error(getFriendlyApiError(err, 'Failed to remove photo.'));
                      }
                    }}
                    className="text-xs font-medium text-text-secondary hover:text-danger text-left w-fit transition-colors"
                  >
                    Remove photo
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-text-primary flex justify-between">
                <span>Display Name</span>
                <span className="text-xs text-text-tertiary">{displayName.length}/60</span>
              </label>
              <Input
                value={displayName}
                onChange={e => setDisplayName(e.target.value.slice(0, 60))}
                placeholder="Your full name"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-text-primary">Email</label>
              <Input value={profile.email} disabled className="opacity-75 cursor-not-allowed" />
            </div>

            <div className="flex justify-end">
              <Button onClick={handleSavePersonalInfo} loading={loading} disabled={!hasNameChanges}>
                Save Profile
              </Button>
            </div>
          </div>
        </section>

        {/* Section 2: Design Statistics */}
        <section className="flex flex-col md:flex-row gap-8 items-start border-b border-border pb-10">
          <div className="w-full md:w-1/3">
            <h3 className="text-[15px] font-semibold text-text-primary mb-1">Design Statistics</h3>
            <p className="text-sm text-text-secondary">Activity across your completed room projects.</p>
          </div>
          <div className="w-full md:w-2/3">
            <div className="bg-surface border border-border rounded-xl p-6 shadow-sm">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-y-6 gap-x-6">
                <div>
                  <h4 className="text-xs font-semibold text-text-tertiary uppercase tracking-wider mb-1.5">Total Projects</h4>
                  <p className="text-xl font-semibold text-text-primary">{stats?.total_projects ?? '—'}</p>
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-text-tertiary uppercase tracking-wider mb-1.5">Refinements</h4>
                  <p className="text-xl font-semibold text-text-primary">{stats?.total_refinements ?? '—'}</p>
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-text-tertiary uppercase tracking-wider mb-1.5">Favourites</h4>
                  <p className="text-xl font-semibold text-text-primary">{stats?.favorite_designs ?? '—'}</p>
                </div>
                <div className="col-span-2 sm:col-span-2">
                  <h4 className="text-xs font-semibold text-text-tertiary uppercase tracking-wider mb-1.5">Favorite Style</h4>
                  <p className="text-sm text-text-primary font-medium">
                    {stats?.favorite_style ? formatStyleName(stats.favorite_style) : 'None yet'}
                  </p>
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-text-tertiary uppercase tracking-wider mb-1.5">Member Since</h4>
                  <p className="text-sm text-text-primary font-medium">
                    {stats?.member_since ? format(new Date(stats.member_since), 'MMMM yyyy') : '—'}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Section 3: Design Defaults */}
        <section className="flex flex-col md:flex-row gap-8 items-start pb-10">
          <div className="w-full md:w-1/3">
            <h3 className="text-[15px] font-semibold text-text-primary mb-1">Design Defaults</h3>
            <p className="text-sm text-text-secondary">Preferred units, currency, budget tier, and lighting used across new designs.</p>
          </div>
          <div className="w-full md:w-2/3 flex flex-col gap-6">
            <div>
              <label className="text-sm font-medium text-text-primary mb-2 block">Measurement Units</label>
              <div className="flex rounded-lg border border-border bg-surface p-1 w-full">
                {UNIT_OPTIONS.map(opt => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setUnits(opt.value)}
                    className={cn(
                      'flex-1 px-3 py-2 text-xs font-semibold rounded-md transition-all',
                      units === opt.value
                        ? 'bg-surface-alt text-text-primary shadow-sm border border-border/50'
                        : 'text-text-secondary hover:text-text-primary'
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-sm font-medium text-text-primary mb-2 block">Currency</label>
              <div className="flex rounded-lg border border-border bg-surface p-1 w-full">
                {CURRENCY_OPTIONS.map(cur => (
                  <button
                    key={cur}
                    type="button"
                    onClick={() => setCurrency(cur)}
                    className={cn(
                      'flex-1 px-3 py-2 text-xs font-semibold rounded-md transition-all',
                      currency === cur
                        ? 'bg-surface-alt text-text-primary shadow-sm border border-border/50'
                        : 'text-text-secondary hover:text-text-primary'
                    )}
                  >
                    {cur}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-sm font-medium text-text-primary mb-2 block">Default Budget Tier</label>
              <div className="flex rounded-lg border border-border bg-surface p-1 w-full">
                {BUDGET_OPTIONS.map(tier => (
                  <button
                    key={tier}
                    type="button"
                    onClick={() => setDefaultBudget(tier)}
                    className={cn(
                      'flex-1 px-3 py-2 text-xs font-semibold rounded-md transition-all',
                      defaultBudget === tier
                        ? 'bg-surface-alt text-text-primary shadow-sm border border-border/50'
                        : 'text-text-secondary hover:text-text-primary'
                    )}
                  >
                    {tier}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-sm font-medium text-text-primary mb-2 block">Default Lighting</label>
              <div className="flex rounded-lg border border-border bg-surface p-1 w-full">
                {LIGHTING_OPTIONS.map(light => (
                  <button
                    key={light}
                    type="button"
                    onClick={() => setDefaultLighting(light)}
                    className={cn(
                      'flex-1 px-3 py-2 text-xs font-semibold rounded-md transition-all',
                      defaultLighting === light
                        ? 'bg-surface-alt text-text-primary shadow-sm border border-border/50'
                        : 'text-text-secondary hover:text-text-primary'
                    )}
                  >
                    {light}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex justify-end">
              <Button
                onClick={handleSaveDefaults}
                loading={updatePrefs.isPending}
                disabled={!hasDefaultsChanges}
              >
                Save Defaults
              </Button>
            </div>
          </div>
        </section>

      </div>

      {imageToCrop && (
        <ImageCropModal
          isOpen={cropModalOpen}
          imageSrc={imageToCrop}
          onClose={() => setCropModalOpen(false)}
          onCropComplete={handleCropComplete}
        />
      )}
    </div>
  );
}
