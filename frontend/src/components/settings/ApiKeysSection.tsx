import { useState, useEffect } from 'react';
import { useUserKeys, useSaveUserKey, useDeleteUserKey } from '../../api/queries';
import { toast } from '../../lib/toast';
import { getFriendlyApiError } from '../../utils/errors';
import { Loader2, Key, Trash2, CheckCircle2, AlertTriangle, X } from 'lucide-react';
import { Select, SelectItem } from '../primitives/Select';
import { Button } from '../primitives/Button';
import { logger } from '../../lib/logger';
import { useAuth } from '../../auth/AuthProvider';
import { api } from '../../api/client';
import type { User } from '../../api/types';

export function ApiKeysSection() {
  const { profile, setProfile } = useAuth();
  const { data: keys, isLoading: keysLoading } = useUserKeys();
  const saveKey = useSaveUserKey();
  const deleteKey = useDeleteUserKey();

  const [savingSettings, setSavingSettings] = useState(false);
  const [testingImageKey, setTestingImageKey] = useState(false);
  const [imageTestStatus, setImageTestStatus] = useState<{ ok: boolean; msg: string } | null>(null);

  type ModelDef = {
    id: string;
    label: string;
    badge: string;
    vision?: boolean;
    provider?: string;
    supports_image_generation?: boolean;
    supports_text?: boolean;
    supports_streaming?: boolean;
    supports_json?: boolean;
    supports_reasoning?: boolean;
    recommended?: boolean;
    tier?: string;
    speed?: string;
  };

  const [providerForms, setProviderForms] = useState<Record<string, { apiKey: string; textModel: string; imageModel: string; accountId?: string }>>({
    gemini:     { apiKey: '', textModel: '', imageModel: '' },
    replicate:  { apiKey: '', textModel: '', imageModel: '' },
    groq:       { apiKey: '', textModel: '', imageModel: '' },
    cloudflare: { apiKey: '', textModel: '', imageModel: '', accountId: '' },
  });

  const [supportedModels, setSupportedModels] = useState<Record<string, { text: ModelDef[]; image: ModelDef[] }>>({});
  const [modelsLoading, setModelsLoading] = useState(true);

  useEffect(() => {
    const EMPTY_MODELS = {
      gemini:     { text: [], image: [] },
      replicate:  { text: [], image: [] },
      groq:       { text: [], image: [] },
      cloudflare: { text: [], image: [] },
    };
    const fetchModels = async () => {
      try {
        const res = await api.get('/config/models') as any;
        const raw = (res && typeof res === 'object' && !Array.isArray(res)) ? res : {};
        const safeData = {
          gemini:     raw.gemini     || { text: [], image: [] },
          replicate:  raw.replicate  || { text: [], image: [] },
          groq:       raw.groq       || { text: [], image: [] },
          cloudflare: raw.cloudflare || { text: [], image: [] },
        };
        setSupportedModels(safeData);
        setProviderForms(prev => {
          const next = { ...prev };
          if (safeData.gemini.text.length > 0 && next.gemini && !next.gemini.textModel)
            next.gemini = { ...next.gemini, textModel: safeData.gemini.text[0].id };
          if (safeData.gemini.image.length > 0 && next.gemini && !next.gemini.imageModel)
            next.gemini = { ...next.gemini, imageModel: safeData.gemini.image[0].id };
          if (safeData.replicate.image.length > 0 && next.replicate && !next.replicate.imageModel)
            next.replicate = { ...next.replicate, imageModel: safeData.replicate.image[0].id };
          if (safeData.groq.text.length > 0 && next.groq && !next.groq.textModel)
            next.groq = { ...next.groq, textModel: safeData.groq.text[0].id };
          if (safeData.cloudflare.image.length > 0 && next.cloudflare && !next.cloudflare.imageModel)
            next.cloudflare = { ...next.cloudflare, imageModel: safeData.cloudflare.image[0].id };
          return next;
        });
      } catch (err) {
        logger.error('Failed to fetch supported models:', err);
        setSupportedModels(EMPTY_MODELS);
      } finally {
        setModelsLoading(false);
      }
    };
    fetchModels();
  }, []);

  const handleTestImageKey = async () => {
    setTestingImageKey(true);
    setImageTestStatus(null);
    try {
      const res = await api.post<{ image_ok: boolean; error?: string }>('/settings/keys/test', {
        provider: 'gemini',
        mode: 'image',
      });
      if (res.image_ok) {
        setImageTestStatus({ ok: true, msg: 'Makes pictures: ✓ working' });
        toast.success('Gemini image generation works!');
      } else {
        setImageTestStatus({ ok: false, msg: `Makes pictures: ✗ ${res.error || 'needs billing'}` });
        toast.error(res.error || 'Image test failed');
      }
    } catch (err) {
      toast.error(getFriendlyApiError(err, 'Could not test image key.'));
    } finally {
      setTestingImageKey(false);
    }
  };

  const providers: Record<string, { name: string; textModels?: ModelDef[]; imageModels?: ModelDef[]; desc: string; requiresAccountId?: boolean }> = {
    gemini: {
      name: 'Gemini',
      textModels:  supportedModels.gemini?.text  || [],
      imageModels: supportedModels.gemini?.image || [],
      desc: 'Reads your room (free) + makes new pictures (paid tier).',
    },
    cloudflare: {
      name: 'Cloudflare Workers AI',
      imageModels: supportedModels.cloudflare?.image || [],
      desc: '10,000 free Neurons/day (resets 00:00 UTC). Requires Account ID + API Token.',
      requiresAccountId: true,
    },
    replicate: {
      name: 'Replicate',
      imageModels: supportedModels.replicate?.image || [],
      desc: 'Optional image models on a pay-per-image Replicate account.',
    },
    ...(supportedModels.groq?.text?.length
      ? {
          groq: {
            name: 'Groq',
            textModels: supportedModels.groq.text,
            desc: 'Fast room-reading model.',
          },
        }
      : {}),
  };

  useEffect(() => {
    if (!keys) return;
    setProviderForms(prev => {
      const next = { ...prev };
      keys.forEach(k => {
        if (next[k.provider]) {
          if (k.preferred_text_model)  next[k.provider].textModel  = k.preferred_text_model;
          if (k.preferred_image_model) next[k.provider].imageModel = k.preferred_image_model;
        }
      });
      return next;
    });
  }, [keys]);

  const handleUpdateActiveProvider = async (type: 'text' | 'image', val: string) => {
    setSavingSettings(true);
    try {
      const updates = type === 'text'
        ? { active_text_provider: val }
        : { active_image_provider: val };
      const updatedUser = await api.patch<User>('/auth/me/settings', updates);
      setProfile(updatedUser);
      if (val) {
        toast.success(`${type === 'text' ? 'Analysis' : 'Generation'} provider set to ${val}.`);
      } else {
        toast.success(`${type === 'text' ? 'Analysis' : 'Generation'} provider removed.`);
      }
    } catch (err) {
      toast.error(getFriendlyApiError(err, 'Failed to update active provider.'));
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveKey = async (prov: string) => {
    const form = providerForms[prov];
    const configured = isConfigured(prov);
    
    // Cloudflare requires both Account ID and API Token
    if (prov === 'cloudflare' && !configured) {
      if (!form.accountId || !form.apiKey) {
        toast.error('Cloudflare requires both Account ID and API Token');
        return;
      }
    } else if (!form.apiKey && !configured) {
      toast.error('API key is required for first-time setup');
      return;
    }
    
    try {
      const payload: any = {
        provider: prov,
        api_key: form.apiKey || undefined,
        preferred_text_model:  form.textModel  || undefined,
        preferred_image_model: form.imageModel || undefined,
      };
      
      if (prov === 'cloudflare' && form.accountId) {
        payload.account_id = form.accountId;
      }
      
      await saveKey.mutateAsync(payload);
      toast.success(form.apiKey ? `${prov} credentials saved.` : `${prov} settings updated.`);
      if (form.apiKey) {
        setProviderForms(prev => ({ ...prev, [prov]: { ...prev[prov], apiKey: '', accountId: '' } }));
      }
    } catch (err: any) {
      toast.error(getFriendlyApiError(err, 'Failed to save. Make sure your credentials are valid.'));
    }
  };

  const handleDeleteKey = async (prov: string) => {
    if (!confirm(`Remove your ${prov} API key? This will also clear it as an active provider.`)) return;
    try {
      await deleteKey.mutateAsync(prov);
      // Also clear it as active provider if it was selected
      const updates: Partial<User> = {};
      if (profile?.active_text_provider === prov) updates.active_text_provider = null as any;
      if (profile?.active_image_provider === prov) updates.active_image_provider = null as any;
      if (Object.keys(updates).length > 0) {
        const updatedUser = await api.patch<User>('/auth/me/settings', updates);
        setProfile(updatedUser);
      }
      toast.success(`${prov} key removed.`);
    } catch (err: any) {
      toast.error(getFriendlyApiError(err, 'Failed to remove key.'));
    }
  };

  const isConfigured      = (prov: string) => keys?.some(k => k.provider === prov);
  const configuredTextModel  = (prov: string) => keys?.find(k => k.provider === prov)?.preferred_text_model;
  const configuredImageModel = (prov: string) => keys?.find(k => k.provider === prov)?.preferred_image_model;

  if (keysLoading || !profile || modelsLoading) {
    return (
      <div className="p-5 border border-border rounded-xl bg-surface flex justify-center">
        <Loader2 className="w-5 h-5 animate-spin text-text-secondary" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8">

      {/* ── Active Provider Selectors ─────────────────────────────────────── */}
      <div className="flex flex-col gap-5 p-5 rounded-xl border border-border bg-surface">
        <div>
          <h4 className="text-sm font-semibold text-text-primary flex items-center gap-2 mb-1">
            <Key className="w-4 h-4 text-accent" />
            Active Providers
          </h4>
          <p className="text-xs text-text-secondary">
            Select which configured provider to use for analysis (text) and generation (image).
          </p>
        </div>

        <div className="flex flex-col sm:flex-row flex-wrap gap-4">
          {/* Text provider */}
          <div className="flex flex-col gap-2 flex-1 min-w-[200px]">
            <label className="text-xs font-medium text-text-primary">Analysis Provider (Text)</label>
            <div className="flex items-center gap-2">
              <Select
                value={profile.active_text_provider || ''}
                onValueChange={val => handleUpdateActiveProvider('text', val)}
                disabled={savingSettings}
              >
                <SelectItem value="">Select a provider…</SelectItem>
                <SelectItem value="gemini">Gemini</SelectItem>
                {(supportedModels.groq?.text?.length ?? 0) > 0 && <SelectItem value="groq">Groq</SelectItem>}
              </Select>
              {profile.active_text_provider && (
                <button
                  type="button"
                  onClick={() => handleUpdateActiveProvider('text', '')}
                  disabled={savingSettings}
                  title="Remove active text provider"
                  className="flex-shrink-0 p-2 rounded-lg text-text-tertiary hover:text-red-600 hover:bg-red-50 dark:hover:text-red-400 dark:hover:bg-red-900/20 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            {!profile.active_text_provider && (
              <span className="text-[11px] text-red-600 dark:text-red-400 flex items-center gap-1">
                <AlertTriangle className="w-3 h-3 flex-shrink-0" /> Required for redesign
              </span>
            )}
          </div>

          {/* Image provider */}
          <div className="flex flex-col gap-2 flex-1 min-w-[200px]">
            <label className="text-xs font-medium text-text-primary">Generation Provider (Image)</label>
            <div className="flex items-center gap-2">
              <Select
                value={profile.active_image_provider || ''}
                onValueChange={val => handleUpdateActiveProvider('image', val)}
                disabled={savingSettings}
              >
                <SelectItem value="">Select a provider…</SelectItem>
                <SelectItem value="cloudflare">Cloudflare (Free)</SelectItem>
                <SelectItem value="replicate">Replicate</SelectItem>
                <SelectItem value="gemini">Gemini</SelectItem>
              </Select>
              {profile.active_image_provider && (
                <button
                  type="button"
                  onClick={() => handleUpdateActiveProvider('image', '')}
                  disabled={savingSettings}
                  title="Remove active image provider"
                  className="flex-shrink-0 p-2 rounded-lg text-text-tertiary hover:text-red-600 hover:bg-red-50 dark:hover:text-red-400 dark:hover:bg-red-900/20 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            {!profile.active_image_provider && (
              <span className="text-[11px] text-red-600 dark:text-red-400 flex items-center gap-1">
                <AlertTriangle className="w-3 h-3 flex-shrink-0" /> Required for redesign
              </span>
            )}
          </div>
        </div>
      </div>

      {/* ── Per-Provider Key & Model Config ──────────────────────────────── */}
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-medium text-text-primary">Provider Keys &amp; Models</h4>
          {isConfigured('gemini') && (
            <Button
              type="button"
              variant="secondary"
              size="xs"
              loading={testingImageKey}
              onClick={handleTestImageKey}
            >
              Test making a picture (~4¢)
            </Button>
          )}
        </div>
        {imageTestStatus && (
          <p className={`text-xs ${imageTestStatus.ok ? 'text-success' : 'text-danger'}`}>
            {imageTestStatus.msg}
          </p>
        )}
        <p className="text-xs text-text-secondary leading-relaxed">
          If you use a free Gemini key, Google may use your photos to improve its products. A key with billing turned on doesn&apos;t.
        </p>

        {Object.entries(providers).map(([prov, config]) => {
          const configured = isConfigured(prov);
          const hasText  = (config.textModels?.length  ?? 0) > 0;
          const hasImage = (config.imageModels?.length ?? 0) > 0;

          const isButtonDisabled =
            !providerForms[prov].apiKey &&
            (!configured || (
              (!hasText  || providerForms[prov].textModel  === configuredTextModel(prov)) &&
              (!hasImage || providerForms[prov].imageModel === configuredImageModel(prov))
            )) || saveKey.isPending;

          return (
            <div
              key={prov}
              className={`p-4 rounded-xl border transition-colors ${
                configured
                  ? 'border-border bg-surface'
                  : 'border-dashed border-border-strong bg-transparent'
              }`}
            >
              {/* Card header */}
              <div className="flex justify-between items-center mb-4">
                <div className="flex items-center gap-2 flex-wrap">
                  <h5 className="text-sm font-semibold capitalize text-text-primary">{config.name}</h5>
                  {configured && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[#DCFCE7] text-[#166534] dark:bg-green-900/40 dark:text-green-300">
                      <CheckCircle2 className="w-3 h-3" /> Configured
                    </span>
                  )}
                  <p className="text-[11px] text-text-secondary">{config.desc}</p>
                </div>

                {configured && (
                  <button
                    type="button"
                    onClick={() => handleDeleteKey(prov)}
                    disabled={deleteKey.isPending}
                    className="p-1.5 ml-2 flex-shrink-0 text-text-tertiary hover:text-red-600 hover:bg-red-50 dark:hover:text-red-400 dark:hover:bg-red-900/30 rounded-md transition-colors"
                    title={`Remove ${config.name} key`}
                  >
                    {deleteKey.isPending && deleteKey.variables === prov
                      ? <Loader2 className="w-4 h-4 animate-spin" />
                      : <Trash2 className="w-4 h-4" />}
                  </button>
                )}
              </div>

              {/* Fields */}
              <div className="flex flex-col md:flex-row flex-wrap gap-3 items-end">
                {/* Account ID (Cloudflare only) */}
                {config.requiresAccountId && (
                  <div className="flex flex-col gap-1.5 flex-1 min-w-[180px]">
                    <label htmlFor={`account-id-${prov}`} className="text-[11px] font-medium text-text-secondary uppercase tracking-wide">
                      Account ID
                    </label>
                    <input
                      id={`account-id-${prov}`}
                      name={`account-id-${prov}`}
                      type="text"
                      placeholder="Cloudflare Account ID…"
                      className="w-full h-11 px-3 py-2 bg-background border border-border rounded-lg text-sm text-text-primary placeholder:text-text-tertiary focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-all"
                      value={providerForms[prov].accountId || ''}
                      onChange={e => setProviderForms(prev => ({ ...prev, [prov]: { ...prev[prov], accountId: e.target.value } }))}
                    />
                  </div>
                )}
                
                {/* API Key */}
                <div className="flex flex-col gap-1.5 flex-1 min-w-[180px]">
                  <label htmlFor={`api-key-${prov}`} className="text-[11px] font-medium text-text-secondary uppercase tracking-wide">
                    {configured ? 'Overwrite API Key' : config.requiresAccountId ? 'API Token' : 'API Key'}
                  </label>
                  <input
                    id={`api-key-${prov}`}
                    name={`api-key-${prov}`}
                    type="password"
                    placeholder={`${config.name} ${config.requiresAccountId ? 'API Token' : 'API Key'}…`}
                    className="w-full h-11 px-3 py-2 bg-background border border-border rounded-lg text-sm text-text-primary placeholder:text-text-tertiary focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-all"
                    value={providerForms[prov].apiKey}
                    onChange={e => setProviderForms(prev => ({ ...prev, [prov]: { ...prev[prov], apiKey: e.target.value } }))}
                  />
                </div>

                {/* Text Model */}
                {hasText && (
                  <div className="flex flex-col gap-1.5 flex-1 min-w-[180px]">
                    <label className="text-[11px] font-medium text-text-secondary uppercase tracking-wide">Text Model</label>
                    <Select
                      value={providerForms[prov].textModel}
                      onValueChange={val => setProviderForms(prev => ({ ...prev, [prov]: { ...prev[prov], textModel: val } }))}
                    >
                      {config.textModels?.map(m => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.label}
                          {m.vision === false && (
                            <span className="ml-1.5 text-text-tertiary text-[10px]">📝 Text Only</span>
                          )}
                          {configuredTextModel(prov) === m.id && (
                            <span className="ml-1.5 text-text-tertiary text-[10px]">(Saved)</span>
                          )}
                        </SelectItem>
                      ))}
                    </Select>
                  </div>
                )}

                {/* Image Model */}
                {hasImage && (
                  <div className="flex flex-col gap-1.5 flex-1 min-w-[180px]">
                    <label className="text-[11px] font-medium text-text-secondary uppercase tracking-wide">Image Model</label>
                    <Select
                      value={providerForms[prov].imageModel}
                      onValueChange={val => setProviderForms(prev => ({ ...prev, [prov]: { ...prev[prov], imageModel: val } }))}
                    >
                      {config.imageModels?.map(m => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.label}
                          {configuredImageModel(prov) === m.id && (
                            <span className="ml-1.5 text-text-tertiary text-[10px]">(Saved)</span>
                          )}
                        </SelectItem>
                      ))}
                    </Select>
                  </div>
                )}

                {/* Save */}
                <div className="w-full md:w-auto min-w-[100px] flex-none">
                  <Button
                    type="button"
                    variant="primary"
                    disabled={isButtonDisabled}
                    onClick={() => handleSaveKey(prov)}
                    className="w-full h-11"
                  >
                    {saveKey.isPending && saveKey.variables?.provider === prov
                      ? <Loader2 className="w-4 h-4 animate-spin" />
                      : 'Save'}
                  </Button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

    </div>
  );
}
