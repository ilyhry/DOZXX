import { useEffect, useState } from 'react';
import { isSafeMediaUrl } from '../lib/validation';
import type { GalleryPage, SiteSettings } from '../types/gallery';

interface BackgroundLayerProps {
  settings: SiteSettings;
  activePage?: GalleryPage | null;
}

export function BackgroundLayer({ settings, activePage }: BackgroundLayerProps) {
  const [isPortraitImage, setIsPortraitImage] = useState(false);

  const usePageOverride = activePage && activePage.backgroundType !== 'inherit';
  const bgType = usePageOverride ? activePage.backgroundType : settings.backgroundType;
  const bgValue = (usePageOverride ? activePage.backgroundValue : settings.backgroundValue) || '#09090B';
  const overlayOpacity = usePageOverride
    ? activePage.backgroundOverlayOpacity
    : settings.backgroundOverlayOpacity;
  const blurPx = settings.backgroundBlur || 0;

  useEffect(() => {
    setIsPortraitImage(false);
  }, [bgValue]);

  const themeFallback =
    settings.theme === 'pitch'
      ? '#000000'
      : settings.theme === 'obsidian'
        ? '#0D0E12'
        : '#09090B';

  if (bgType === 'image' && isSafeMediaUrl(bgValue)) {
    return (
      <div
        className="fixed inset-0 z-0 pointer-events-none overflow-hidden bg-black"
        aria-hidden="true"
      >
        <img
          src={bgValue}
          alt=""
          referrerPolicy="no-referrer"
          onLoad={(e) => {
            const img = e.currentTarget;
            if (img.naturalWidth > 0 && img.naturalHeight > img.naturalWidth * 1.15) {
              setIsPortraitImage(true);
            }
          }}
          className={`w-full h-full ${
            isPortraitImage ? 'object-contain object-center' : 'object-cover scale-105'
          }`}
          style={{
            filter: blurPx > 0 ? `blur(${blurPx}px)` : undefined,
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            backgroundColor: `rgba(9, 9, 11, ${Math.min(0.95, Math.max(0, overlayOpacity / 100))})`,
          }}
        />
      </div>
    );
  }

  if (bgType === 'gradient' && bgValue) {
    return (
      <div
        className="fixed inset-0 z-0 pointer-events-none"
        aria-hidden="true"
        style={{ background: bgValue }}
      />
    );
  }

  return (
    <div
      className="fixed inset-0 z-0 pointer-events-none"
      aria-hidden="true"
      style={{ backgroundColor: bgType === 'color' && bgValue ? bgValue : themeFallback }}
    />
  );
}
