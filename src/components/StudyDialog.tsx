import { X } from 'lucide-react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import type { ReactNode } from 'react';
import { DialogClose, DialogOverlay, DialogPortal, DialogDescription as BaseDescription } from '@/components/ui/dialog';
import { useStudy } from '@/context/StudyContext';

export function StudyDialogContent({children}: {children: ReactNode}) {
  const {data} = useStudy();
  return <DialogPortal><DialogOverlay className="bg-[#231637]/65"/><DialogPrimitive.Content data-theme={data.settings.theme} data-motion={data.settings.motion} className="study-dialog fixed left-1/2 top-1/2 z-50 grid -translate-x-1/2 -translate-y-1/2 gap-4 border p-5 shadow-lg sm:p-6">
    {children}
    <DialogClose className="icon-button absolute right-3 top-3" aria-label="Zavřít dialog"><X size={18}/></DialogClose>
  </DialogPrimitive.Content></DialogPortal>;
}
export function StudyDialogDescription({children}: {children: ReactNode}) { return <BaseDescription className="study-dialog-description">{children}</BaseDescription>; }
