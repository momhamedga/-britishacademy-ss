"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";
import { Upload, X } from "lucide-react";
import Button from "./Button";
import Input from "./Input";
import {
  handleFileDropRemove,
  hasFileDropValue,
  resetFileInputIfCleared,
} from "@/lib/file-drop-control";

export interface FileDropProps {
  id: string;
  label: string;
  urlInputName?: string;
  urlValue?: string;
  previewSrc?: string;
  fallbackSrc?: string;
  selectedFileName?: string | null;
  accept?: string;
  aspect?: "square" | "landscape" | "thumbnail";
  showPreview?: boolean;
  showUrlInput?: boolean;
  showLabel?: boolean;
  chooseLabel?: string;
  disabled?: boolean;
  onUrlChange?: (url: string) => void;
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
  showPreview = true,
  showUrlInput = true,
  showLabel = true,
  chooseLabel = "Choose image file",
  disabled = false,
  onUrlChange,
  onFileSelect,
  onRemove,
}: FileDropProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const resolvedPreviewSrc = previewSrc || fallbackSrc;
  const isFallback = resolvedPreviewSrc === fallbackSrc;
  const hasValue = hasFileDropValue({
    selectedFileName,
    urlValue: urlValue ?? "",
    previewSrc,
    fallbackSrc,
  });

  useEffect(() => {
    resetFileInputIfCleared(selectedFileName, inputRef.current);
  }, [selectedFileName]);

  const handleRemove = () => {
    handleFileDropRemove(inputRef, onRemove);
  };

  return (
    <div
      className="flex flex-col gap-3 rounded-ba-md border border-ba-border bg-ba-surface-2 p-4"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        if (disabled) return;
        const file = event.dataTransfer.files[0];
        if (file) onFileSelect(file);
      }}
    >
      <div className={`flex items-center gap-2 ${showLabel ? "justify-between" : "justify-end"}`}>
        {showLabel && (
          <label htmlFor={showUrlInput ? `${id}-url` : `${id}-file`} className="ba-label text-ba-text">
            {label}
          </label>
        )}
        {hasValue ? (
          <Button
            variant="ghost"
            size="sm"
            disabled={disabled}
            onClick={handleRemove}
          >
            <X className="h-4 w-4" aria-hidden="true" />
            <span>Remove</span>
          </Button>
        ) : null}
      </div>

      {showPreview && (
        <div
          className={[
            "relative overflow-hidden rounded-ba-sm border border-ba-border bg-white flex items-center justify-center",
            aspect === "thumbnail"
              ? "h-12 w-12 shrink-0"
              : `w-full ${aspect === "square" ? "aspect-square" : "aspect-video"}`,
          ].join(" ")}
        >
          <Image
            src={resolvedPreviewSrc}
            alt={label}
            fill
            sizes="(max-width: 768px) 100vw, 320px"
            unoptimized
            className={isFallback ? "object-contain p-6 opacity-40" : "object-cover"}
          />
        </div>
      )}

      <div className="flex flex-col gap-2">
        <input
          ref={inputRef}
          id={`${id}-file`}
          type="file"
          accept={accept}
          className="sr-only"
          disabled={disabled}
          onChange={(event) => {
            const file = event.target.files?.[0] ?? null;
            onFileSelect(file);
          }}
        />
        <Button
          variant="secondary"
          size="md"
          fullWidth
          className="min-w-0"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
        >
          <Upload className="h-4 w-4" aria-hidden="true" />
          <span className="min-w-0 truncate">{selectedFileName || chooseLabel}</span>
        </Button>

        {showUrlInput && (
          <Input
            id={`${id}-url`}
            name={urlInputName}
            type="url"
            value={urlValue ?? ""}
            onChange={(event) => onUrlChange?.(event.target.value)}
            placeholder="Or paste an image URL"
          />
        )}
      </div>
    </div>
  );
}
