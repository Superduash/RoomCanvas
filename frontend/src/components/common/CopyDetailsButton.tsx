import { useState } from 'react';
import { Copy, Check } from 'lucide-react';
import { Button } from '../primitives/Button';
import { toast } from '../../lib/toast';

interface CopyDetailsButtonProps {
  rawError?: string | null;
  generationId?: number | null;
  code?: string;
}

export function CopyDetailsButton({ rawError, generationId, code }: CopyDetailsButtonProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const details = [
      `Time: ${new Date().toISOString()}`,
      code ? `Code: ${code}` : null,
      generationId ? `Generation ID: ${generationId}` : null,
      rawError ? `Details: ${rawError}` : 'Details: No raw error recorded',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      await navigator.clipboard.writeText(details);
      setCopied(true);
      toast.success('Details copied');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy");
    }
  };

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={handleCopy}
      icon={copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
    >
      {copied ? 'Copied' : 'Copy details'}
    </Button>
  );
}
