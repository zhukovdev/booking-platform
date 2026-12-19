"use client";

import { useState } from "react";
import Image from "next/image";
import { HallPhoto } from "@/data/halls";

interface HallGalleryProps {
  hallName: string;
  photos: HallPhoto[];
}

export function HallGallery({ hallName, photos }: HallGalleryProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const safeIndex = activeIndex < photos.length ? activeIndex : 0;
  const current = photos[safeIndex] ?? photos[0];

  return (
    <div className="space-y-3">
      <div className="relative aspect-[4/3] w-full overflow-hidden border border-hairline bg-subtle">
        <Image
          src={current.src}
          alt={current.alt}
          fill
          priority
          sizes="(max-width: 1024px) 100vw, 58vw"
          className="object-cover photo-warm"
        />
      </div>

      <div className="flex items-center justify-between text-xs text-muted">
        <span>{current.caption}</span>
        <span className="tabular-nums">
          {safeIndex + 1} / {photos.length}
        </span>
      </div>

      <div
        className={`grid gap-3 pt-1 ${
          photos.length === 2 ? "grid-cols-2" : "grid-cols-3"
        }`}
      >
        {photos.map((photo, idx) => {
          const active = idx === safeIndex;
          return (
            <button
              key={photo.src}
              type="button"
              onClick={() => setActiveIndex(idx)}
              aria-label={`Показать фото ${idx + 1} зала ${hallName}`}
              className={`relative aspect-[4/3] overflow-hidden border transition-colors cursor-pointer ${
                active
                  ? "border-accent"
                  : "border-hairline opacity-75 hover:opacity-100"
              }`}
            >
              <Image
                src={photo.src}
                alt={photo.alt}
                fill
                sizes="(max-width: 1024px) 33vw, 18vw"
                className="object-cover"
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}
