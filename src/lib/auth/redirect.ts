export function sanitizeRedirectPath(input: string | null | undefined): string {
  if (!input || typeof input !== 'string') {
    return '/';
  }

  const trimmed = input.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('/\\') ||
    trimmed.includes('\\') ||
    /[\x00-\x1f\x7f]/.test(trimmed)
  ) {
    return '/';
  }

  return trimmed;
}
