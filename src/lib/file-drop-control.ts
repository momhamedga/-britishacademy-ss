export function hasFileDropValue({
  selectedFileName,
  urlValue,
  previewSrc,
  fallbackSrc,
}: {
  selectedFileName: string | null;
  urlValue: string;
  previewSrc: string | undefined;
  fallbackSrc: string;
}): boolean {
  return Boolean(
    selectedFileName ||
      (urlValue && urlValue !== fallbackSrc) ||
      (previewSrc && previewSrc !== fallbackSrc)
  );
}

export function resetFileInput(input: { value: string } | null): void {
  if (input) input.value = "";
}

export function resetFileInputIfCleared(
  selectedFileName: string | null,
  input: { value: string } | null
): void {
  if (!selectedFileName) resetFileInput(input);
}

export function handleFileDropRemove(
  inputRef: { current: { value: string } | null },
  onRemove: () => void
): void {
  resetFileInput(inputRef.current);
  onRemove();
}

export function createCredentialPhotoRemoveHandler(
  selectedFile: unknown | null,
  clearSelectedFile: () => void,
  removeExistingPhoto?: () => void
): () => void {
  return () => {
    if (selectedFile) clearSelectedFile();
    else removeExistingPhoto?.();
  };
}
