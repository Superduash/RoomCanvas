import { useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { ArrowLeft, Sparkles, Check, Lightbulb, Home, Layers, Palette } from 'lucide-react';
import { getDesignStyleById, DESIGN_STYLES } from '../data/designStyles';
import { Button } from '../components/primitives/Button';
import { Badge } from '../components/primitives/Badge';
import { useUIStore } from '../store/uiStore';
import { toast } from '../lib/toast';
import { needsColorBorder } from '../utils/colorHelpers';

function StyleImage({
  src,
  alt,
  colors,
  className = '',
}: {
  src: string;
  alt: string;
  colors: { name: string; hex: string }[];
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    const c1 = colors[0]?.hex || '#EAE4DC';
    const c2 = colors[1]?.hex || '#C8B9A6';
    const c3 = colors[2]?.hex || '#8C7A6B';
    return (
      <div
        className={`flex flex-col items-center justify-center text-center p-6 ${className}`}
        style={{
          background: `linear-gradient(135deg, ${c1} 0%, ${c2} 55%, ${c3} 100%)`,
        }}
      >
        <div className="bg-black/45 backdrop-blur-sm text-white px-4 py-2 rounded-full text-xs font-medium">
          Sample preview — add image to public{src}
        </div>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      onError={() => setFailed(true)}
      className={className}
      loading="lazy"
    />
  );
}

export function StyleDetailPage() {
  const { styleId } = useParams<{ styleId: string }>();
  const navigate = useNavigate();
  const setSelectedStyle = useUIStore((s) => s.setSelectedStyle);
  const style = getDesignStyleById(styleId);

  if (!style) {
    return (
      <div className="mx-auto max-w-2xl px-6 py-20 text-center page-enter">
        <h1 className="text-2xl font-semibold text-text-primary mb-2">Style not found</h1>
        <p className="text-sm text-text-secondary mb-6">
          That aesthetic style does not exist in our catalogue.
        </p>
        <Link to="/upload">
          <Button variant="primary">Browse Styles</Button>
        </Link>
      </div>
    );
  }

  const handleUseStyle = () => {
    setSelectedStyle(style.id);
    navigate(`/upload?style=${encodeURIComponent(style.id)}`);
  };

  return (
    <div className="mx-auto max-w-content px-4 sm:px-6 py-8 sm:py-12 page-enter">
      {/* Back Nav */}
      <div className="mb-6">
        <button
          onClick={() => navigate(-1)}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-text-secondary hover:text-text-primary transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </button>
      </div>

      {/* Hero Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start mb-12">
        <div className="lg:col-span-7">
          <div className="overflow-hidden rounded-2xl border border-border bg-surface-alt shadow-sm aspect-video w-full">
            <StyleImage
              src={style.heroImage}
              alt={`${style.name} interior design`}
              colors={style.colors}
              className="w-full h-full object-cover"
            />
          </div>
        </div>

        <div className="lg:col-span-5 flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="accent">Est. {style.budgetTag} Spending Tier</Badge>
            <span className="text-xs font-medium text-text-tertiary">{style.tagline}</span>
          </div>

          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-text-primary">
            {style.name}
          </h1>

          <p className="text-base text-text-secondary leading-relaxed">
            {style.description}
          </p>

          {/* Color Palette */}
          <div className="pt-2">
            <div className="flex items-center gap-2 mb-3">
              <Palette className="h-4 w-4 text-text-tertiary" />
              <h3 className="text-xs font-semibold uppercase tracking-widest text-text-secondary">
                Colour Palette
              </h3>
            </div>
            <div className="flex flex-wrap gap-3">
              {style.colors.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(c.hex);
                    toast.success(`Copied ${c.hex}`);
                  }}
                  className="flex items-center gap-2 rounded-lg border border-border bg-surface px-2.5 py-1.5 hover:border-accent/50 transition-colors"
                >
                  <span
                    className={`h-5 w-5 rounded-md shrink-0 ${needsColorBorder(c.hex) ? 'border border-border/50' : ''}`}
                    style={{ backgroundColor: c.hex }}
                  />
                  <span className="text-xs font-medium text-text-primary">{c.name}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Primary CTA */}
          <div className="pt-3 flex flex-col sm:flex-row gap-3">
            <Button
              variant="primary"
              size="lg"
              className="w-full sm:w-auto justify-center"
              icon={<Sparkles className="h-4 w-4" />}
              onClick={handleUseStyle}
            >
              Use This Style
            </Button>
          </div>
        </div>
      </div>

      {/* Details Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-12">
        <div className="rounded-xl border border-border bg-surface p-5 shadow-sm">
          <div className="flex items-center gap-2 mb-3">
            <Layers className="h-4 w-4 text-accent" />
            <h3 className="text-xs font-semibold uppercase tracking-widest text-text-secondary">
              Suggested Design Elements
            </h3>
          </div>
          <ul className="space-y-2">
            {style.furniture.map((item) => (
              <li key={item} className="flex items-start gap-2 text-sm text-text-primary">
                <Check className="h-4 w-4 text-accent shrink-0 mt-0.5" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
          <div className="mt-4 pt-3 border-t border-border/60 flex flex-wrap gap-1.5">
            {style.materials.map((mat) => (
              <Badge key={mat} variant="outline" className="text-[11px]">
                {mat}
              </Badge>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-surface p-5 shadow-sm">
          <div className="flex items-center gap-2 mb-3">
            <Lightbulb className="h-4 w-4 text-accent" />
            <h3 className="text-xs font-semibold uppercase tracking-widest text-text-secondary">
              Lighting Preferences
            </h3>
          </div>
          <p className="text-sm text-text-secondary leading-relaxed">{style.lighting}</p>
        </div>

        <div className="rounded-xl border border-border bg-surface p-5 shadow-sm">
          <div className="flex items-center gap-2 mb-3">
            <Home className="h-4 w-4 text-accent" />
            <h3 className="text-xs font-semibold uppercase tracking-widest text-text-secondary">
              Suitable For
            </h3>
          </div>
          <div className="flex flex-wrap gap-2">
            {style.suitableRooms.map((room) => (
              <Badge key={room} variant="default" className="text-xs px-2.5 py-1">
                {room}
              </Badge>
            ))}
          </div>
        </div>
      </div>

      {/* Gallery Examples */}
      {style.galleryImages.length > 0 && (
        <div className="mb-12">
          <h2 className="text-lg font-semibold text-text-primary mb-4">Example Spaces</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {style.galleryImages.map((imgSrc, idx) => (
              <div
                key={imgSrc}
                className="overflow-hidden rounded-xl border border-border bg-surface-alt aspect-[16/10]"
              >
                <StyleImage
                  src={imgSrc}
                  alt={`${style.name} example ${idx + 1}`}
                  colors={style.colors}
                  className="w-full h-full object-cover"
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Other Styles Strip */}
      <div className="border-t border-border pt-8">
        <h2 className="text-base font-semibold text-text-primary mb-4">Explore Other Aesthetics</h2>
        <div className="flex flex-wrap gap-2">
          {DESIGN_STYLES.filter((s) => s.id !== style.id).map((other) => (
            <Link
              key={other.id}
              to={`/styles/${other.id}`}
              className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium text-text-secondary hover:text-text-primary hover:border-accent/50 transition-colors"
            >
              {other.name}
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
