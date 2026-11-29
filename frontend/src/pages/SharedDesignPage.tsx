import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, AlertTriangle } from 'lucide-react';
import { API_PREFIX } from '../api/client';
import { CompareSlider, CompareSliderSkeleton } from '../components/results/CompareSlider';
import { Button } from '../components/primitives/Button';

interface SharedDesignData {
  original_url: string;
  result_url: string;
  style: string;
  style_name: string;
  room_type: string;
  created_at: string;
}

export default function SharedDesignPage() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<SharedDesignData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!token) return;
    setLoading(true);
    fetch(`${API_PREFIX}/shared/${encodeURIComponent(token)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('Shared design not found or link was turned off.');
        return res.json();
      })
      .then((json: SharedDesignData) => setData(json))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load shared design.'))
      .finally(() => setLoading(false));
  }, [token]);

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl px-4 sm:px-6 py-12">
        <CompareSliderSkeleton />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto max-w-md px-6 py-20 text-center flex flex-col items-center">
        <AlertTriangle className="h-10 w-10 text-text-tertiary mb-4" />
        <h1 className="text-xl font-semibold text-text-primary mb-2">Link unavailable</h1>
        <p className="text-sm text-text-secondary mb-6">{error}</p>
        <Link to="/upload">
          <Button variant="primary">Try with your room</Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 py-10">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-semibold text-text-primary">
            {data.room_type} · {data.style_name}
          </h1>
          <p className="text-sm text-text-secondary mt-1">
            Drag the slider to compare before and after.
          </p>
        </div>
        <Link to={`/upload?style=${encodeURIComponent(data.style)}`}>
          <Button variant="primary" iconRight={<ArrowRight className="h-4 w-4" />}>
            Try with your room
          </Button>
        </Link>
      </div>

      <div className="rounded-2xl border border-border bg-surface p-2 shadow-sm">
        <CompareSlider
          beforeSrc={data.original_url}
          afterSrc={data.result_url}
          beforeLabel="Before"
          afterLabel="After"
          objectFit="contain"
        />
      </div>
    </div>
  );
}
