import { useRef, useState } from 'react';
import {
  HOSP_CATALOG_GALLERY,
  HOSP_MENU_ILLUSTRATIONS_PACK,
  ImagePlus,
  Images,
  Trash2,
  X,
} from '../../hospitality/shared/HospIcons';
import { HospitalityLottie } from '../../hospitality/shared/HospitalityLottie';
import { HOSP_LOTTIE_PACK_LIST } from '../../hospitality/shared/hospitalityLottiePack';
import { hospErrorMessage } from '../../hospitality/shared/hospitalityLogic';
import { MenuItemMedia } from '../../hospitality/shared/MenuItemMedia';
import { uploadHospitalityImage } from '../../services/hospitalityService';
import { Button } from './HospUi';

interface Props {
  companyId: string;
  value: string | null | undefined;
  iconKey?: string | null;
  disabled?: boolean;
  onChange: (url: string, suggestedIconKey?: string) => void;
}

/**
 * Complete image selector for Hospitality Menu & Company Logo:
 *  1) Upload & auto-compress to 800x600 WebP (`hospitality-media` Supabase Storage)
 *  2) 1-click gallery of the 24 studio Saudi hospitality visuals
 *  3) Direct URL input or clear to fall back to the Mobbin Squircle icon
 */
export function ImagePickerField({ companyId, value, iconKey, disabled, onChange }: Props) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const publicUrl = await uploadHospitalityImage(companyId, file);
      onChange(publicUrl);
    } catch (e) {
      setError(hospErrorMessage(e));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <div className="w-28 shrink-0 overflow-hidden rounded-2xl border border-[#e5e5e5]">
          <MenuItemMedia imageUrl={value} iconKey={iconKey} />
        </div>

        <div className="flex flex-1 flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={disabled || uploading}
              onClick={() => fileRef.current?.click()}
            >
              <ImagePlus className="h-4 w-4" />
              {uploading ? 'جار الضغط والرفع...' : 'رفع صورة من الجهاز'}
            </Button>

            <Button
              variant="soft"
              disabled={disabled || uploading}
              onClick={() => setGalleryOpen(true)}
            >
              <Images className="h-4 w-4" />
              معرض الصور والرسوم التوضيحية (34 رسمة)
            </Button>

            {value && (
              <Button variant="danger" disabled={disabled} onClick={() => onChange('')}>
                <Trash2 className="h-4 w-4" />
                إزالة
              </Button>
            )}
          </div>

          <input
            dir="ltr"
            disabled={disabled}
            value={value ?? ''}
            onChange={e => onChange(e.target.value)}
            placeholder="أو الصق رابط صورة مباشر https://..."
            className="w-full rounded-xl bg-white px-3 py-1.5 text-xs text-[#141414] outline-none focus:ring-2 focus:ring-[#141414]"
          />
          {error && <span className="text-xs text-[#b42318]">{error}</span>}
        </div>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml"
        className="hidden"
        onChange={e => void handleFile(e.target.files?.[0])}
      />

      {galleryOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="flex max-h-[88vh] w-full max-w-4xl flex-col rounded-[24px] bg-white p-6">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-semibold">معرض صور الضيافة السعودية الجاهز</h3>
                <p className="text-xs text-[#707070]">اختر صورة عالية الدقة ليتم ربطها بالصنف وأيقونته تلقائيا.</p>
              </div>
              <button
                type="button"
                onClick={() => setGalleryOpen(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#f3f3f3]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto">
              <div className="mb-4">
                <div className="mb-2 text-xs font-semibold text-[#707070]">
                  رسوم Lottie المتحركة للمقهى والباريستا (Coffee Shop Lottie Pack)
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {HOSP_LOTTIE_PACK_LIST.map(anim => (
                    <button
                      key={anim.url}
                      type="button"
                      onClick={() => {
                        onChange(anim.url, anim.fallbackIcon);
                        setGalleryOpen(false);
                      }}
                      className={`overflow-hidden rounded-2xl border bg-[#fafafa] text-start transition-colors ${
                        value === anim.url ? 'border-2 border-[#141414]' : 'border-[#e6e6e6] hover:border-[#141414]'
                      }`}
                    >
                      <div className="flex aspect-[4/3] w-full items-center justify-center bg-[#f3f3f3] p-2">
                        <HospitalityLottie scene={anim.scene} forcePlay className="h-full w-full" />
                      </div>
                      <div className="p-2.5 text-xs font-semibold">{anim.titleAr}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="mb-4">
                <div className="mb-2 text-xs font-semibold text-[#707070]">
                  رسوم المنيو التوضيحية (Menu Vector Illustrations Pack — 6 رسوم)
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {HOSP_MENU_ILLUSTRATIONS_PACK.map(ill => (
                    <button
                      key={ill.url}
                      type="button"
                      onClick={() => {
                        onChange(ill.url, ill.iconKey);
                        setGalleryOpen(false);
                      }}
                      className={`overflow-hidden rounded-2xl border bg-[#fafafa] text-start transition-colors ${
                        value === ill.url ? 'border-2 border-[#141414]' : 'border-[#e6e6e6] hover:border-[#141414]'
                      }`}
                    >
                      <img src={ill.url} alt={ill.labelAr} className="aspect-[4/3] w-full object-cover" loading="lazy" />
                      <div className="p-2.5 text-xs font-semibold">{ill.labelAr}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="mb-2 text-xs font-semibold text-[#707070]">صور أصناف الضيافة الثابتة (24 صورة)</div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                {HOSP_CATALOG_GALLERY.map(g => (
                  <button
                    key={g.url}
                    type="button"
                    onClick={() => {
                      onChange(g.url, g.iconKey);
                      setGalleryOpen(false);
                    }}
                    className={`overflow-hidden rounded-2xl border text-start transition-colors ${
                      value === g.url ? 'border-2 border-[#141414]' : 'border-[#e6e6e6] hover:border-[#141414]'
                    }`}
                  >
                    <img src={g.url} alt={g.labelAr} className="aspect-[4/3] w-full object-cover" loading="lazy" />
                    <div className="p-2.5 text-xs font-semibold">{g.labelAr}</div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
