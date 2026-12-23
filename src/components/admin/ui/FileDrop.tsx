"use client";

import { useRef } from "react";
import Image from "next/image";
import { Upload, X } from "lucide-react";
import Button from "./Button";
import Input from "./Input";

export interface FileDropProps {
  id: string;
  label: string;
  urlInputName: string;
  urlValue: string;
  previewSrc: string;
  fallbackSrc?: string;
  selectedFileName?: string | null;
  accept?: string;
  aspect?: "square" | "landscape";
  onUrlChange: (url: string) => void;
  onFileSelect: (file: File | null) => void;
  onRemove: () => void;
}

export default function FileDrop({
  id,
  label,
  urlInputName,
  urlValue,
  previewSrc,
  fallbackSrc = "/logo.webp",
  selectedFileName = null,
  accept = "image/*",
  aspect = "landscape",
  onUrlChange,
  onFileSelect,
  onRemove,
}: FileDropProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const isFallback = previewSrc === fallbackSrc;
  const hasValue = Boolean(selectedFileName || (urlValue && urlValue !== fallbackSrc));

  return (
    <div className="flex flex-col gap-3 rounded-ba-md border border-ba-border bg-ba-surface-2 p-4">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={`${id}-url`} className="ba-label text-ba-text">
          {label}
        </label>
        {hasValue ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              if (inputRef.current) inputRef.current.value = "";
              onRemove();
            }}
          >
            <X className="h-4 w-4" aria-hidden="true" />
            <span>Remove</span>
          </Button>
        ) : null}
      </div>

      <div
        className={[
          "relative w-full overflow-hidden rounded-ba-sm border border-ba-border bg-white flex items-center justify-center",
          aspect === "square" ? "aspect-square" : "aspect-video",
        ].join(" ")}
      >
        <Image
          src={previewSrc || fallbackSrc}
          alt={label}
          fill
          sizes="(max-width: 768px) 100vw, 320px"
          unoptimized
          className={isFallback ? "object-contain p-6 opacity-40" : "object-cover"}
        />
      </div>

      <div className="flex flex-col gap-2">
        <input
          ref={inputRef}
          id={`${id}-file`}
          type="file"
          accept={accept}
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0] ?? null;
            onFileSelect(file);
          }}
        />
        <Button
          variant="secondary"
          size="md"
          fullWidth
          onClick={() => inputRef.current?.click()}
        >
          <Upload className="h-4 w-4" aria-hidden="true" />
          <span>{selectedFileName ? selectedFileName : "Choose image file"}</span>
        </Button>

        <Input
          id={`${id}-url`}
          name={urlInputName}
          type="url"
          value={urlValue}
          onChange={(event) => onUrlChange(event.target.value)}
          placeholder="Or paste an image URL"
        />
      </div>
    </div>
  );
}
