import { useEffect, useState } from 'react';
import { PackageX, SquircleIcon, type HospIconKey } from './HospIcons';
import { HospitalityLottie } from './HospitalityLottie';
import { isLottieJsonUrl } from './hospitalityLottiePack';

interface Props {
  imageUrl?: string | null;
  iconKey?: string | null;
  alt?: string;
  unavailableLabel?: string | null;
  badgeText?: string | null;
  aspectClass?: string;
  className?: string;
}

/**
 * Renders a menu item photo (4:3 in portrait, 16:10 in landscape by default) with
 * smooth skeleton loading and automatic Mobbin 30% Squircle icon fallback.
 */
export function MenuItemMedia({
  imageUrl,
  iconKey,
  alt = '',
  unavailableLabel,
  badgeText,
  aspectClass = 'aspect-[4/3] landscape:aspect-[16/10]',
  className = '',
}: Props) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setFailed(false);
    setLoaded(false);
  }, [imageUrl]);

  const isLottie = isLottieJsonUrl(imageUrl);
  const showImg = Boolean(imageUrl && !isLottie && !failed);

  return (
    <div className={`relative flex ${aspectClass} w-full items-center justify-center overflow-hidden bg-[#f3f3f3] ${className}`}>
      {isLottie ? (
        <HospitalityLottie
          src={imageUrl}
          fallbackIcon={(iconKey as HospIconKey | null | undefined) ?? 'hot_coffee'}
          ariaLabel={alt || 'رسوم الضيافة المتحركة'}
          className="h-full w-full p-2"
        />
      ) : showImg ? (
        <>
          {!loaded && <div className="absolute inset-0 animate-pulse bg-[#efefef]" />}
          <img
            src={imageUrl!}
            alt={alt}
            loading="lazy"
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
            className={`h-full w-full object-cover transition-opacity duration-200 ${loaded ? 'opacity-100' : 'opacity-0'}`}
          />
        </>
      ) : (
        <SquircleIcon icon={iconKey} size="xl" />
      )}

      {badgeText && !unavailableLabel && (
        <span className="absolute start-3 top-3 rounded-full bg-white/95 px-3 py-1 text-xs font-semibold text-[#141414]">
          {badgeText}
        </span>
      )}

      {unavailableLabel && (
        <div className="absolute inset-0 flex items-center justify-center bg-white/75 backdrop-blur-[1px]">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#141414] px-3.5 py-1.5 text-xs font-semibold text-white">
            <PackageX className="h-3.5 w-3.5" />
            {unavailableLabel}
          </span>
        </div>
      )}
    </div>
  );
}
