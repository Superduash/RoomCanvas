import { useState } from 'react';
import { cn } from '../../lib/utils';

interface ResponsiveImageProps {
  src: string;
  thumb?: string | null;
  medium?: string | null;
  width?: number | null;
  height?: number | null;
  alt: string;
  sizes?: string;
  priority?: boolean;
  className?: string;
  draggable?: boolean;
  onLoadComplete?: () => void;
}

const FALLBACK_SVG =
  "data:image/svg+xml;charset=UTF-8,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 300' fill='%23f3f4f6'%3E%3Crect width='400' height='300'/%3E%3Ctext x='50%25' y='50%25' text-anchor='middle' font-family='sans-serif' font-size='16' fill='%239ca3af'%3EImage Unavailable%3C/text%3E%3C/svg%3E";

export function ResponsiveImage({
  src,
  thumb,
  medium,
  width,
  height,
  alt,
  sizes = '(min-width: 1024px) 33vw, 100vw',
  priority = false,
  className,
  draggable = false,
  onLoadComplete,
}: ResponsiveImageProps) {
  const [loaded, setLoaded] = useState(false);
  const [errored, setErrored] = useState(false);

  const srcSetParts: string[] = [];
  if (thumb) srcSetParts.push(`${thumb} 480w`);
  if (medium) srcSetParts.push(`${medium} 960w`);
  if (srcSetParts.length > 0 && src) srcSetParts.push(`${src} 1600w`);
  const srcSet = srcSetParts.length > 0 ? srcSetParts.join(', ') : undefined;

  return (
    <img
      src={errored || !src ? FALLBACK_SVG : src}
      srcSet={!errored ? srcSet : undefined}
      sizes={srcSet ? sizes : undefined}
      width={width ?? undefined}
      height={height ?? undefined}
      alt={alt}
      draggable={draggable}
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      fetchPriority={priority ? 'high' : undefined}
      onLoad={() => {
        setLoaded(true);
        onLoadComplete?.();
      }}
      onError={() => {
        setErrored(true);
        setLoaded(true);
        onLoadComplete?.();
      }}
      style={width && height ? { aspectRatio: `${width} / ${height}` } : undefined}
      className={cn(
        'transition-opacity duration-300',
        loaded ? 'opacity-100' : 'opacity-0',
        className
      )}
    />
  );
}
