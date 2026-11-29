import { useEffect, useRef, useState, useCallback } from 'react';
import { useLocation, useNavigate, Link } from 'react-router-dom';
import { AlertTriangle, RefreshCw, ArrowLeft, Loader2, Sparkles } from 'lucide-react';
import { AnalysisStepper } from '../components/analysis/AnalysisStepper';
import { Button } from '../components/primitives/Button';
import { usePollGeneration } from '../hooks/usePollGeneration';
import { ProviderWarning } from '../components/common/ProviderWarning';
import { useAnalyzeRoom, useGenerateDesign, useActiveProvider } from '../api/queries';
import type { AnalyzeResponse } from '../api/types';
import { useUIStore } from '../store/uiStore';
import { logger } from '../lib/logger';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { getGenerationErrorInfo } from '../utils/errors';
import { CopyDetailsButton } from '../components/common/CopyDetailsButton';

const STEPS = [
  'Uploading your photo',
  'Looking at your room',
  'Designing the new look',
  'Saving your pictures',
];

const STEP_DURATION_MS = 2500;

type WorkflowState = 'IDLE' | 'ANALYZING' | 'GENERATING' | 'COMPLETE' | 'ERROR';

export function AnalysisPage() {
  const location = useLocation();
  const navigate = useNavigate();

  const customization = location.state?.customization || {};
  const { pendingFile, selectedStyleId } = useUIStore();

  const [workflowState, setWorkflowState] = useState<WorkflowState>('IDLE');
  const [analysis, setAnalysis] = useState<AnalyzeResponse | null>(null);
  
  const [currentStep, setCurrentStep] = useState(0);
  const [stepperDone, setStepperDone] = useState(false);
  const [generationId, setGenerationId] = useState<number | null>(null);
  const [generateError, setGenerateError] = useState<string | null>(null);

  const { data: activeProvider, isLoading: providerLoading } = useActiveProvider();
  const analyzeMutation = useAnalyzeRoom();
  const generateDesign = useGenerateDesign();
  const { setIsGenerating } = useUIStore();
  const queryClient = useQueryClient();
  const hasNavigated = useRef(false);

  const handleGenerationComplete = useCallback(async (gen: any) => {
    if (hasNavigated.current) return;
    hasNavigated.current = true;
    
    logger.info('Generation completed. Invalidating caches and navigating.');
    setIsGenerating(false);
    
    await queryClient.invalidateQueries({ queryKey: ['history'] });
    if (gen.project_id) {
      await queryClient.invalidateQueries({ queryKey: ['project_timeline', gen.project_id] });
    }
    
    // Prefetch the project timeline (the exact key ResultsPage uses) before navigating
    if (gen.project_id) {
      await queryClient.prefetchQuery({
        queryKey: ['project_timeline', gen.project_id],
        queryFn: () => api.get(`/projects/${gen.project_id}`),
      });
    }
    
    // Small buffer to avoid a race with eventual-consistency on the just-completed write
    await new Promise((r) => setTimeout(r, 300));
    
    setWorkflowState('COMPLETE');
    // Important: Route to the project ID, not the generation ID!
    navigate(`/results/${gen.project_id}`, { replace: true });
  }, [navigate, queryClient, setIsGenerating]);

  const { generation, isPending, isCompleted, isFailed } = usePollGeneration(generationId, handleGenerationComplete);

  const hasStartedWorkflow = useRef(false);

  const runWorkflow = async () => {
    try {
      setGenerateError(null);
      setIsGenerating(true);
      
      let currentAnalysisId = analysis?.analysis_id;
      
      if (!currentAnalysisId) {
        logger.info('Analyze started');
        setWorkflowState('ANALYZING');
        const analysisResult = await analyzeMutation.mutateAsync({ 
           image: pendingFile!, 
           style: selectedStyleId! 
        });
        logger.info('Analyze completed');
        setAnalysis(analysisResult);
        currentAnalysisId = analysisResult.analysis_id;
      }

      logger.info('Generate started');
      setWorkflowState('GENERATING');
      
      const genResult = await generateDesign.mutateAsync({ 
         analysisId: currentAnalysisId, 
         customization,
         forceNew: true // Ensure we get a fresh attempt
      });
      setGenerationId(genResult.id);
    } catch (err) {
      setWorkflowState('ERROR');
      setIsGenerating(false);
      setGenerateError(err instanceof Error ? err.message : 'An error occurred during generation workflow');
    }
  };

  useEffect(() => {
    if (hasStartedWorkflow.current) return;
    if (providerLoading) return;
    
    if (activeProvider && !activeProvider.is_available) {
      return;
    }
    if (!pendingFile || !selectedStyleId) {
       return;
    }

    hasStartedWorkflow.current = true;
    runWorkflow();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [providerLoading, activeProvider]);


  // Auto-advance stepper on a fixed cadence
  useEffect(() => {
    if (stepperDone || workflowState === 'IDLE' || workflowState === 'ERROR') return;
    const interval = setInterval(() => {
      setCurrentStep((prev) => {
        if (prev >= STEPS.length - 1) {
          clearInterval(interval);
          setStepperDone(true);
          return prev;
        }
        return prev + 1;
      });
    }, STEP_DURATION_MS);
    
    // Fast-forward if generation completes early
    if (workflowState === 'COMPLETE' || isCompleted || isFailed) {
      clearInterval(interval);
      setCurrentStep(STEPS.length - 1);
      setStepperDone(true);
    }
    
    return () => clearInterval(interval);
  }, [stepperDone, workflowState, isCompleted, isFailed]);



  // Handle background generation failure
  useEffect(() => {
    if (isFailed && generation?.error) {
      setWorkflowState('ERROR');
      setIsGenerating(false);
      setGenerateError(generation.error);
    }
  }, [isFailed, generation, setIsGenerating]);

  const handleRetry = () => {
    setGenerateError(null);
    setWorkflowState('IDLE');
    setGenerationId(null);
    setCurrentStep(0);
    setStepperDone(false);
    hasStartedWorkflow.current = false;
  };

  // If missing upload context, show redirect state
  if (!pendingFile || !selectedStyleId) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] px-6 text-center page-enter">
        <div className="h-16 w-16 rounded-2xl bg-surface-alt border border-border flex items-center justify-center mb-6 shadow-sm">
          <AlertTriangle className="h-7 w-7 text-text-tertiary" />
        </div>
        <h1 className="text-xl font-semibold text-text-primary mb-2">Session Expired</h1>
        <p className="text-base text-text-secondary mb-8 max-w-sm leading-relaxed">
          This analysis session has expired or the page was refreshed. Let's start a new design.
        </p>
        <Link to="/upload">
          <Button variant="primary" size="lg">Start New Design</Button>
        </Link>
      </div>
    );
  }

  // Missing provider state
  if (activeProvider && !activeProvider.is_available) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] px-6 text-center page-enter">
        <ProviderWarning className="max-w-md mx-auto mb-6" />
      </div>
    );
  }

  // Error state
  if (workflowState === 'ERROR' || generateError) {
    const errInfo = getGenerationErrorInfo(generateError || generation?.error, generation?.error_code);
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] px-6 text-center page-enter">
        <div className="flex items-center justify-center h-16 w-16 rounded-2xl bg-danger-subtle border border-danger/20 mb-6 shadow-sm">
          <AlertTriangle className="h-7 w-7 text-danger" />
        </div>
        <h1 className="text-xl font-semibold text-text-primary mb-2">Design failed</h1>
        <p className="text-base text-text-secondary mb-6 max-w-md">
          {errInfo.message}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          {errInfo.fix && (
            <Link to={errInfo.fix.to}>
              <Button variant="primary" size="lg">{errInfo.fix.label}</Button>
            </Link>
          )}
          <Button variant={errInfo.fix ? 'secondary' : 'primary'} size="lg" onClick={handleRetry} icon={<RefreshCw className="h-4 w-4" />}>
            Try again
          </Button>
          <Link to="/upload">
            <Button variant="ghost" size="lg" icon={<ArrowLeft className="h-4 w-4" />}>
              Back to upload
            </Button>
          </Link>
          <CopyDetailsButton rawError={generateError || generation?.error} generationId={generationId} code={errInfo.code} />
        </div>
      </div>
    );
  }



  return (
    <div className="mx-auto w-full max-w-2xl px-6 py-20 flex flex-col items-center page-enter min-h-[80vh] justify-center">
      {/* Hero / Header */}
      <div className="text-center mb-12 flex flex-col items-center">
        <div className="relative mb-8">
          <div className="relative flex items-center justify-center h-20 w-20 rounded-full bg-surface border border-border shadow-md">
            {stepperDone && (isPending || workflowState === 'GENERATING' || workflowState === 'ANALYZING') ? (
               <Loader2 className="h-8 w-8 text-accent animate-spin" />
            ) : (
               <Sparkles className="h-8 w-8 text-accent" />
            )}
          </div>
        </div>
        
        <h1 className="text-3xl md:text-4xl font-semibold tracking-tight text-text-primary mb-3">
          Making your design
        </h1>
        <p className="text-base text-text-secondary max-w-md">
          This takes about a minute. You can leave this page — it will be in your library when it&apos;s done.
        </p>
      </div>

      {/* Stepper Area */}
      <div className="w-full max-w-md mx-auto">
        <AnalysisStepper steps={STEPS} currentIndex={currentStep} />
      </div>
    </div>
  );
}
